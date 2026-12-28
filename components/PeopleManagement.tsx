import React, { useState, useEffect, useMemo, useRef } from 'react';
import html2canvas from 'html2canvas';
import { ArrowLeftIcon, PlusIcon, StarIcon, ChartBarIcon, TrophyIcon, SearchIcon, FilterIcon, UserIcon, BookOpenIcon, ClockIcon, DocumentTextIcon, PencilIcon, TrashIcon, UserGroupIcon, ExclamationIcon, SaveIcon, XIcon, DownloadIcon, PrinterIcon, CheckCircleIcon } from './icons';
import type { Page, Employee, Evaluation, TechnicalEvaluation, Achievement, User, UserAccessLog, ShiftReport, ProductionOrderData, EmployeeCourse, EmployeeAbsence, EmployeeVacation, EmployeeResponsibility, OrgUnit, OrgPosition, EmployeeDocument, KaizenProblem } from '../types';
import { fetchTable, insertItem, updateItem, deleteItem, deleteItemByColumn, fetchByColumn, uploadFile } from '../services/supabaseService';
import {
    MonthlyEngagementSummary,
    PersonalBestRecord,
    computeMonthlyEngagement,
    computeEmployeeBestRecords,
    formatIntervalFriendly,
} from '../utils/engagementCalculator';
import {
    EPI_CATALOG,
    PARTS_TOOLS_CATALOG,
    EpiRequest,
    loadEpiRequests,
    createEpiRequest,
    formatDateTimeBR,
} from '../services/epiRequestService';
import {
    MonthlyChaEvaluation,
    loadMonthlyChaEvaluations,
    formatMonthShort,
    getCurrentMonthKey,
} from '../services/monthlyChaService';
import {
    ATTITUDE_CATEGORIES,
    AttitudeActionCategory,
    EmployeeAttitudeAction,
    loadAttitudeActions,
    createAttitudeAction,
    getCategoryMeta,
} from '../services/attitudeActionService';
import {
    EmployeeDailyFeedback,
    loadDailyFeedbacks,
    acknowledgeDailyFeedback,
    getFeedbackCategoryMeta,
} from '../services/dailyFeedbackService';
import { MonthlyChaManager, EmployeeChaEvolutionModal } from './MonthlyChaManager';
import { MotivationMessagesConfig } from './MotivationMessagesConfig';

interface QuestionConfig {
    id: string;
    section: string;
    text: string;
    correct: string;
    options: string[];
}

const TREFILA_QUESTIONS: QuestionConfig[] = [
    {
        id: 'q1',
        section: 'Matéria-Prima (Entrada)',
        text: 'Qual é o nome técnico da matéria-prima que utilizamos na trefila?',
        correct: 'Fio Máquina',
        options: ['Fio Máquina', 'Vergalhão CA50', 'Bobina Laminada a Frio', 'Arame Recozido']
    },
    {
        id: 'q2',
        section: 'Matéria-Prima (Entrada)',
        text: 'Quais são as bitolas de Fio Máquina que temos disponíveis hoje para o processo?',
        correct: '8.00mm, 6.50mm, 6.35mm e 5.50mm',
        options: [
            '8.00mm, 6.50mm, 6.35mm e 5.50mm',
            '10.00mm, 8.00mm, 6.00mm e 4.20mm',
            '12.50mm, 10.00mm, 8.00mm e 6.30mm',
            '8.00mm, 7.00mm, 6.00mm e 5.00mm'
        ]
    },
    {
        id: 'q3',
        section: 'Produto Final (Saída)',
        text: 'Como chamamos comercialmente o produto que sai da nossa trefila?',
        correct: 'Rolo CA60 (ou Aço CA60)',
        options: ['Rolo CA60 (ou Aço CA60)', 'Vergalhão CA50', 'Arame Recozido Galvanizado', 'Treliça Eletrosoldada H8']
    },
    {
        id: 'q4',
        section: 'Produto Final (Saída)',
        text: 'Cite 5 bitolas diferentes que produzimos na trefila após o processo de redução.',
        correct: '6.0mm, 5.8mm, 5.6mm, 5.0mm, 4.2mm, 4.1mm, 3.8mm',
        options: [
            '6.0mm, 5.8mm, 5.6mm, 5.0mm, 4.2mm, 4.1mm, 3.8mm',
            '12.0mm, 10.0mm, 8.0mm, 6.3mm, 5.0mm',
            '8.0mm, 6.5mm, 6.35mm, 5.5mm, 3.2mm',
            '4.2mm, 3.8mm, 3.4mm, 3.0mm, 2.8mm'
        ]
    },
    {
        id: 'q5',
        section: 'Aplicação (Valor)',
        text: 'O Rolo CA60 que produzimos é a matéria-prima principal para quais produtos finais na nossa fábrica?',
        correct: 'Fabricação de Treliças, Vergalhões (corte e dobra) e Estribos',
        options: [
            'Fabricação de Treliças, Vergalhões (corte e dobra) e Estribos',
            'Lajes Treliçadas, Pregos e Telas Soldadas',
            'Chapas Finas, Tubos de Aço e Vigas U',
            'Arame Farpado, Pregos e Cordoalhas'
        ]
    }
];

const TRELICA_QUESTIONS: QuestionConfig[] = [
    {
        id: 'q1',
        section: 'Codificação e Identificação',
        text: 'Como identificamos nossos modelos de treliça na produção?',
        correct: 'Pela letra "H" seguida do número que indica a altura (ex: H8, H12)',
        options: [
            'Pela letra "H" seguida do número que indica a altura (ex: H8, H12)',
            'Pela letra "T" seguida do peso por metro (ex: T8, T12)',
            'Pela bitola do ferro inferior (ex: 3.8, 4.2)',
            'Pela letra "V" seguida do vão máximo suportado (ex: V8, V12)'
        ]
    },
    {
        id: 'q2',
        section: 'Codificação e Identificação',
        text: 'Se eu pedir uma H12, o que esse "12" representa?',
        correct: 'A altura da treliça (em centímetros)',
        options: [
            'A altura da treliça (em centímetros)',
            'O comprimento da barra (em metros)',
            'A bitola do ferro superior (em milímetros)',
            'O número de senoides por metro'
        ]
    },
    {
        id: 'q3',
        section: 'Estrutura e Composição',
        text: 'Descreva a disposição dos ferros em uma treliça padrão.',
        correct: '1 ferro superior, 2 ferros na senoide (zigue-zague) e 2 ferros inferiores',
        options: [
            '1 ferro superior, 2 ferros na senoide (zigue-zague) e 2 ferros inferiores',
            '2 ferros superiores, 1 ferro na senoide e 1 ferro inferior',
            '1 ferro superior, 1 ferro na senoide e 2 ferros inferiores',
            '2 ferros superiores, 2 ferros na senoide e 2 ferros inferiores'
        ]
    },
    {
        id: 'q4',
        section: 'Padronização',
        text: 'Quais são os comprimentos padrão das barras que produzimos?',
        correct: '6 metros e 12 metros',
        options: [
            '6 metros e 12 metros',
            '8 metros e 10 metros',
            '5 metros e 10 metros',
            '6 metros e 9 metros'
        ]
    },
    {
        id: 'q5',
        section: 'Demonstração de Domínio (O "Caso Real")',
        text: 'Escolha um modelo que você domina (ex: H12 Leve) e me detalhe as bitolas utilizadas nele.',
        correct: 'H12 Leve -> Superior: 5.8mm | Senoide: 3.2mm | Inferior: 3.8mm',
        options: [
            'H12 Leve -> Superior: 5.8mm | Senoide: 3.2mm | Inferior: 3.8mm',
            'H12 Leve -> Superior: 6.0mm | Senoide: 3.8mm | Inferior: 4.2mm',
            'H12 Leve -> Superior: 5.0mm | Senoide: 3.2mm | Inferior: 4.2mm',
            'H12 Leve -> Superior: 8.0mm | Senoide: 3.2mm | Inferior: 5.8mm'
        ]
    }
];

export interface HabilidadeQuestionConfig {
    id: string;
    text: string;
}

const HABILIDADE_QUESTIONS: HabilidadeQuestionConfig[] = [
    { id: 'h1', text: 'Já operou ponte rolante?' },
    { id: 'h2', text: 'Já consegue tirar balanço da ponte rolante?' },
    { id: 'h3', text: 'Já acompanhou e participou de limpeza (dos k7s)?' },
    { id: 'h4', text: 'Já acompanhou e participou de descarga de rolos?' },
    { id: 'h5', text: 'Já acompanhou e retirou pacotes de treliças da máquina?' }
];

export interface AtitudeQuestionConfig {
    id: string;
    category: string;
    text: string;
}

const ATITUDE_QUESTIONS: AtitudeQuestionConfig[] = [
    { id: 'a1_1', category: 'Organização e Limpeza (5S)', text: 'Deixa a área limpa e organizada?' },
    { id: 'a1_2', category: 'Organização e Limpeza (5S)', text: 'Guarda cada coisa no seu devido lugar?' },
    { id: 'a2_1', category: 'Assiduidade e Disciplina', text: 'Chega no horário?' },
    { id: 'a2_2', category: 'Assiduidade e Disciplina', text: 'Respeita as normas da empresa?' },
    { id: 'a2_3', category: 'Assiduidade e Disciplina', text: 'Usa os EPIs de forma correta?' },
    { id: 'a3_1', category: 'Iniciativa e Melhoria Contínua', text: 'Proativo para solucionar problemas?' },
    { id: 'a3_2', category: 'Iniciativa e Melhoria Contínua', text: 'Busca aprender?' },
    { id: 'a3_3', category: 'Iniciativa e Melhoria Contínua', text: 'É comunicativo? Questiona bastante?' },
    { id: 'a4_1', category: 'Trabalho em Equipe e Postura', text: 'Tem espírito cooperativo com a equipe?' },
    { id: 'a4_2', category: 'Trabalho em Equipe e Postura', text: 'Tem boa comunicação?' },
    { id: 'a4_3', category: 'Trabalho em Equipe e Postura', text: 'Tem boa postura Ética?' }
];

const ATITUDE_CATEGORIES = Array.from(new Set(ATITUDE_QUESTIONS.map(q => q.category)));

interface PeopleManagementProps {
    setPage: (page: Page) => void;
    currentUser: User | null;
}

// Helper for resizing images (Mobile Optimization)
const resizeImage = (file: File, maxWidth = 1200, quality = 0.7): Promise<File> => {
    return new Promise((resolve, reject) => {
        if (!file.type.match(/image.*/)) {
            resolve(file); // Not an image, return original
            return;
        }
        const reader = new FileReader();
        reader.onload = (readerEvent: any) => {
            const image = new Image();
            image.onload = () => {
                const canvas = document.createElement('canvas');
                let width = image.width;
                let height = image.height;
                if (width > maxWidth) {
                    height *= maxWidth / width;
                    width = maxWidth;
                }
                canvas.width = width;
                canvas.height = height;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                    ctx.drawImage(image, 0, 0, width, height);
                    const dataUrl = canvas.toDataURL('image/jpeg', quality);
                    const byteString = atob(dataUrl.split(',')[1]);
                    const ab = new ArrayBuffer(byteString.length);
                    const ia = new Uint8Array(ab);
                    for (let i = 0; i < byteString.length; i++) {
                        ia[i] = byteString.charCodeAt(i);
                    }
                    const blob = new Blob([ab], { type: 'image/jpeg' });
                    const resizedFile = new File([blob], file.name, { type: 'image/jpeg' });
                    resolve(resizedFile);
                } else {
                    resolve(file); // Fallback
                }
            };
            image.src = readerEvent.target.result;
        };
        reader.onerror = (e) => reject(e);
        reader.readAsDataURL(file);
    });
};

// Funções utilitárias para evitar bugs de fuso horário (timezone shift) no JavaScript
const toLocalIsoDate = (dt: Date): string =>
    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;

const formatDbDate = (dateStr: string | null | undefined): string => {
    if (!dateStr) return '-';
    const parts = dateStr.split('T')[0].split('-');
    if (parts.length === 3) {
        const [y, m, d] = parts;
        return `${d}/${m}/${y}`;
    }
    return new Date(dateStr).toLocaleDateString('pt-BR');
};

const parseAbsenceReason = (rawReason?: string | null): {
    periodMode: 'full_day' | 'time' | null;
    timeLabel: string;
    cleanReason: string;
} => {
    const text = String(rawReason || '').trim();
    if (!text) return { periodMode: null, timeLabel: '', cleanReason: '' };

    const fullMatch = text.match(/^\[Dia todo\]\s*(.*)$/i);
    if (fullMatch) {
        return { periodMode: 'full_day', timeLabel: 'Dia todo', cleanReason: fullMatch[1].trim() };
    }

    const timeMatch = text.match(/^\[Horário:\s*([^\]]+)\]\s*(.*)$/i);
    if (timeMatch) {
        return { periodMode: 'time', timeLabel: timeMatch[1].trim(), cleanReason: timeMatch[2].trim() };
    }

    return { periodMode: null, timeLabel: '', cleanReason: text };
};

const composeAbsenceReason = (
    periodMode: 'full_day' | 'time',
    timeRange: string,
    cleanReason: string
): string => {
    const prefix =
        periodMode === 'full_day'
            ? '[Dia todo]'
            : `[Horário: ${timeRange.trim()}]`;
    const body = cleanReason.trim();
    return body ? `${prefix} ${body}` : prefix;
};

const getDurationDays = (startStr: string, endStr: string): number => {
    if (!startStr || !endStr) return 0;
    const startParts = startStr.split('T')[0].split('-');
    const endParts = endStr.split('T')[0].split('-');
    if (startParts.length === 3 && endParts.length === 3) {
        const startDate = new Date(Number(startParts[0]), Number(startParts[1]) - 1, Number(startParts[2]));
        const endDate = new Date(Number(endParts[0]), Number(endParts[1]) - 1, Number(endParts[2]));
        return Math.round((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    }
    return 0;
};

const isDateWithinRange = (dateStr: string, startStr: string, endStr: string): boolean => {
    if (!dateStr || !startStr || !endStr) return false;
    const date = new Date(dateStr.split('T')[0] + 'T00:00:00');
    const start = new Date(startStr.split('T')[0] + 'T00:00:00');
    const end = new Date(endStr.split('T')[0] + 'T00:00:00');
    return date >= start && date <= end;
};

const getAvailablePeriods = (admissionDateStr: string | null | undefined): string[] => {
    const periods: string[] = [];
    const now = new Date();
    const currentYear = now.getFullYear();

    if (admissionDateStr) {
        const parts = admissionDateStr.split('-');
        if (parts.length === 3) {
            const admYear = parseInt(parts[0]);
            for (let y = admYear; y <= currentYear + 1; y++) {
                periods.push(y.toString());
            }
            return periods.reverse();
        }
    }

    for (let y = currentYear - 3; y <= currentYear + 1; y++) {
        periods.push(y.toString());
    }
    return periods.reverse();
};

const getPeriodDeadline = (admissionDateStr: string | null | undefined, periodYearStr: string): Date | null => {
    if (!admissionDateStr || !periodYearStr) return null;
    const parts = admissionDateStr.split('T')[0].split('-');
    if (parts.length !== 3) return null;
    const admMonth = parseInt(parts[1], 10) - 1;
    const admDay = parseInt(parts[2], 10);
    const periodYear = parseInt(periodYearStr, 10);
    if (isNaN(periodYear)) return null;

    const deadline = new Date(periodYear + 2, admMonth, admDay);
    deadline.setDate(deadline.getDate() - 1);
    return deadline;
};

interface CltPeriodInfo {
    yearKey: string;
    label: string;           // ex: "12/02/2025 a 11/02/2026"
    acqStart: Date | null;
    acqEnd: Date | null;
    concessiveDeadline: Date | null;
    isAcquired: boolean;     // true quando já completou 12 meses (direito aos 30 dias)
    monthsWorked: number;    // 0..12
    proportionalDays: number; // 2,5 dias por mês (Art. 146 CLT)
}

const getCltPeriodInfo = (
    admissionDateStr: string | null | undefined,
    periodYearStr: string
): CltPeriodInfo => {
    const cleanPeriod = String(periodYearStr || '').trim();
    const yearMatch = cleanPeriod.match(/^(\d{4})$/);
    if (!admissionDateStr || !yearMatch) {
        return {
            yearKey: cleanPeriod,
            label: cleanPeriod || 'Sem Período',
            acqStart: null,
            acqEnd: null,
            concessiveDeadline: null,
            isAcquired: true,
            monthsWorked: 12,
            proportionalDays: 30,
        };
    }

    const parts = admissionDateStr.split('T')[0].split('-');
    if (parts.length !== 3) {
        return {
            yearKey: cleanPeriod,
            label: cleanPeriod,
            acqStart: null,
            acqEnd: null,
            concessiveDeadline: null,
            isAcquired: true,
            monthsWorked: 12,
            proportionalDays: 30,
        };
    }

    const admMonth = parseInt(parts[1], 10) - 1;
    const admDay = parseInt(parts[2], 10);
    const startYear = parseInt(yearMatch[1], 10);

    const acqStart = new Date(startYear, admMonth, admDay);
    const acqEnd = new Date(startYear + 1, admMonth, admDay);
    acqEnd.setDate(acqEnd.getDate() - 1); // 12 meses exatos (ex: 12/02/2025 a 11/02/2026)

    const concessiveDeadline = new Date(startYear + 2, admMonth, admDay);
    concessiveDeadline.setDate(concessiveDeadline.getDate() - 1);

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const isAcquired = today.getTime() >= acqEnd.getTime();
    let monthsWorked = 12;
    if (!isAcquired) {
        if (today.getTime() < acqStart.getTime()) {
            monthsWorked = 0;
        } else {
            const diffDays = Math.floor((today.getTime() - acqStart.getTime()) / (1000 * 60 * 60 * 24));
            monthsWorked = Math.min(11, Math.max(0, Math.floor(diffDays / 30)));
        }
    }
    const proportionalDays = isAcquired ? 30 : Math.min(30, Math.round(monthsWorked * 2.5));

    const fmt = (d: Date) =>
        `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;

    return {
        yearKey: cleanPeriod,
        label: `${fmt(acqStart)} a ${fmt(acqEnd)}`,
        acqStart,
        acqEnd,
        concessiveDeadline,
        isAcquired,
        monthsWorked,
        proportionalDays,
    };
};

const MobileFriendlyDateInput: React.FC<{
    label: string;
    value: string | null | undefined;
    onChange: (val: string) => void;
    disabled?: boolean;
}> = ({ label, value, onChange, disabled }) => {
    // Internal state for text input (DD/MM/YYYY)
    const [textValue, setTextValue] = useState('');

    useEffect(() => {
        if (value) {
            const clean = value.split('T')[0];
            const [y, m, d] = clean.split('-');
            if (y && m && d) {
                setTextValue(`${d}/${m}/${y}`);
            }
        } else {
            setTextValue('');
        }
    }, [value]);

    const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        let val = e.target.value.replace(/\D/g, ''); // Remove non-digits
        if (val.length > 8) val = val.substring(0, 8);

        // Simple mask logic
        let formatted = val;
        if (val.length >= 3) formatted = `${val.substring(0, 2)}/${val.substring(2)}`;
        if (val.length >= 5) formatted = `${formatted.substring(0, 5)}/${formatted.substring(5)}`;

        setTextValue(formatted);

        // Parse if complete (validação sem bug de fuso horário)
        if (val.length === 8) {
            const day = parseInt(val.substring(0, 2), 10);
            const month = parseInt(val.substring(2, 4), 10);
            const year = parseInt(val.substring(4, 8), 10);
            if (year >= 1900 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
                const checkDate = new Date(year, month - 1, day);
                if (
                    checkDate.getFullYear() === year &&
                    checkDate.getMonth() === month - 1 &&
                    checkDate.getDate() === day
                ) {
                    onChange(
                        `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
                    );
                }
            }
        } else if (val.length === 0) {
            onChange('');
        }
    };

    const handleDateSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
        onChange(e.target.value);
    };

    return (
        <div>
            <label className="block text-xs font-semibold text-slate-500 uppercase">{label}</label>
            <div className="relative mt-1">
                <input
                    type="text"
                    disabled={disabled}
                    placeholder="DD/MM/AAAA"
                    className="w-full p-2 border rounded-lg disabled:bg-slate-100 pr-10"
                    value={textValue}
                    onChange={handleTextChange}
                />
                <div className="absolute inset-y-0 right-0 flex items-center pr-2">
                    <div className="relative">
                        <input
                            type="date"
                            className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                            onChange={handleDateSelect}
                            value={value || ''}
                            disabled={disabled}
                        />
                        <button type="button" tabIndex={-1} className="text-slate-400 hover:text-blue-500">
                            <ClockIcon className="h-5 w-5" />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

// --- DASHBOARD COMPONENT ---
const DashboardRH: React.FC<{
    employees: Employee[];
    absences: EmployeeAbsence[];
    vacations: EmployeeVacation[];
    onSelectEmployee?: (emp: Employee, tab?: any) => void;
    onReloadData?: () => void;
}> = ({ employees, absences, vacations, onSelectEmployee, onReloadData }) => {
    const handleSettlePeriod = async (employee: Employee, periodStr: string, daysRemaining: number) => {
        if (!confirm(`Deseja marcar o período ${periodStr} como QUITADO para ${employee.name}? Isso registrará férias gozadas de ${daysRemaining} dias.`)) {
            return;
        }
        try {
            const startYear = parseInt(periodStr);
            const start = new Date(startYear, 0, 1);
            const end = new Date(start);
            end.setDate(start.getDate() + daysRemaining - 1);

            const startDateStr = toLocalIsoDate(start);
            const endDateStr = toLocalIsoDate(end);

            await insertItem('employee_vacations', {
                employeeId: employee.id,
                period: periodStr,
                startDate: startDateStr,
                endDate: endDateStr,
                status: 'Gozada'
            } as any);

            alert(`Férias do período ${periodStr} quitadas com sucesso!`);
            if (onReloadData) onReloadData();
        } catch (e) {
            console.error(e);
            alert('Erro ao quitar período de férias.');
        }
    };

    const totalEmployees = employees.length;
    const activeEmployees = employees.filter(e => e.active).length;
    const inactiveEmployees = totalEmployees - activeEmployees;

    // Simple analysis
    const currentlyOnVacation = vacations.filter(v => {
        if (v.status !== 'Gozada' && v.status !== 'Agendada' && v.status !== 'Programada') return false;
        const todayStr = new Date().toISOString().split('T')[0];
        return isDateWithinRange(todayStr, v.startDate, v.endDate);
    }).length;

    const recentAbsences = absences.length; // Could filter by date

    // Birthday calculations
    const birthdayAlerts = useMemo(() => {
        const alerts: { employee: Employee; daysUntil: number; isToday: boolean; birthDateStr: string; age: number }[] = [];
        const now = new Date();
        const currentMonth = now.getMonth();
        const currentDate = now.getDate();

        employees.forEach(emp => {
            if (!emp.birthDate || !emp.active) return;
            // Parse YYYY-MM-DD manually to avoid timezone shifting
            const parts = emp.birthDate.split('-');
            if (parts.length !== 3) return;
            const birthYear = parseInt(parts[0]);
            const birthMonth = parseInt(parts[1]) - 1; // 0-indexed
            const birthDay = parseInt(parts[2]);

            let nextBirthday = new Date(now.getFullYear(), birthMonth, birthDay);
            
            // If birthday has already occurred this year, check next year's birthday
            if (nextBirthday < new Date(now.getFullYear(), currentMonth, currentDate)) {
                nextBirthday.setFullYear(now.getFullYear() + 1);
            }

            const diffTime = nextBirthday.getTime() - new Date(now.getFullYear(), currentMonth, currentDate).getTime();
            const daysUntil = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
            
            const isToday = birthMonth === currentMonth && birthDay === currentDate;
            const age = nextBirthday.getFullYear() - birthYear;

            // Show alert if birthday is today or within the next 15 days
            if (isToday || daysUntil <= 15) {
                const formattedBirthDate = `${birthDay.toString().padStart(2, '0')}/${(birthMonth + 1).toString().padStart(2, '0')}`;
                alerts.push({
                    employee: emp,
                    daysUntil: isToday ? 0 : daysUntil,
                    isToday,
                    birthDateStr: formattedBirthDate,
                    age
                });
            }
        });

        return alerts.sort((a, b) => a.daysUntil - b.daysUntil);
    }, [employees]);

    // Vacation expiration calculations (Férias Vencendo/A Vencer)
    const vacationAlerts = useMemo(() => {
        const alerts: { employee: Employee; periodStr: string; daysRemaining: number; deadlineStr: string; daysToDeadline: number; isOverdue: boolean }[] = [];
        const now = new Date();

        employees.forEach(emp => {
            if (!emp.admissionDate || !emp.active) return;
            
            const parts = emp.admissionDate.split('-');
            if (parts.length !== 3) return;
            const admYear = parseInt(parts[0]);
            const admMonth = parseInt(parts[1]) - 1;
            const admDay = parseInt(parts[2]);
            const admission = new Date(admYear, admMonth, admDay);

            // Calculate how many completed years since admission
            const yearsWorked = Math.floor((now.getTime() - admission.getTime()) / (1000 * 60 * 60 * 24 * 365.25));
            
            // Check periods for each completed year
            for (let i = 0; i < yearsWorked; i++) {
                const periodStart = new Date(admission);
                periodStart.setFullYear(admission.getFullYear() + i);
                const periodEnd = new Date(admission);
                periodEnd.setFullYear(admission.getFullYear() + i + 1);
                
                // Deadline to take this vacation is 1 year after the period ends (so admissionDate + i + 2 years)
                const deadline = new Date(admission);
                deadline.setFullYear(admission.getFullYear() + i + 2);
                deadline.setDate(deadline.getDate() - 1); // Deadline is usually the day before the anniversary of the 2nd year

                const startYear = periodStart.getFullYear();
                const periodStr = startYear.toString();

                // Find all vacations for this employee that match this period
                const empVacations = vacations.filter(v => {
                    if (v.employeeId !== emp.id) return false;
                    if (!v.period) return false;
                    
                    const normPeriod = v.period.trim();
                    return normPeriod === periodStr || normPeriod.startsWith(periodStr);
                });

                // Calculate total days taken/scheduled/sold
                let daysUsed = 0;
                empVacations.forEach(v => {
                    if (v.status === 'Cancelada') return;
                    const days = getDurationDays(v.startDate, v.endDate);
                    if (!isNaN(days)) {
                        daysUsed += days;
                    }
                });

                const daysRemaining = 30 - daysUsed;

                if (daysRemaining > 0) {
                    const diffTime = deadline.getTime() - now.getTime();
                    const daysToDeadline = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                    const isOverdue = daysToDeadline < 0;

                    // Show alert if overdue or if deadline is in less than 120 days (4 months)
                    if (isOverdue || daysToDeadline <= 120) {
                        alerts.push({
                            employee: emp,
                            periodStr,
                            daysRemaining,
                            deadlineStr: deadline.toLocaleDateString('pt-BR'),
                            daysToDeadline,
                            isOverdue
                        });
                    }
                }
            }
        });

        return alerts.sort((a, b) => a.daysToDeadline - b.daysToDeadline);
    }, [employees, vacations]);

    return (
        <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-100 flex items-center justify-between">
                    <div>
                        <p className="text-sm font-bold text-slate-500 uppercase">Total Colaboradores</p>
                        <p className="text-3xl font-bold text-[#0F3F5C]">{totalEmployees}</p>
                    </div>
                    <UserGroupIcon className="h-10 w-10 text-slate-200" />
                </div>
                <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-100 flex items-center justify-between">
                    <div>
                        <p className="text-sm font-bold text-slate-500 uppercase">Ativos</p>
                        <p className="text-3xl font-bold text-green-600">{activeEmployees}</p>
                    </div>
                    <UserIcon className="h-10 w-10 text-green-100" />
                </div>
                <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-100 flex items-center justify-between">
                    <div>
                        <p className="text-sm font-bold text-slate-500 uppercase">Em Férias (Hoje)</p>
                        <p className="text-3xl font-bold text-blue-600">{currentlyOnVacation}</p>
                    </div>
                    <ClockIcon className="h-10 w-10 text-blue-100" />
                </div>
                <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-100 flex items-center justify-between">
                    <div>
                        <p className="text-sm font-bold text-slate-500 uppercase">Faltas/Ausências</p>
                        <p className="text-3xl font-bold text-red-500">{recentAbsences}</p>
                    </div>
                    <ExclamationIcon className="h-10 w-10 text-red-100" />
                </div>
            </div>

            {/* SEÇÃO DE ALERTAS E LEMBRETES DE RH */}
            {(birthdayAlerts.length > 0 || vacationAlerts.length > 0) && (
                <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-100 animate-fadeIn">
                    <h3 className="font-extrabold text-[#0F3F5C] text-lg mb-4 border-b pb-2 flex items-center gap-2">
                        <ExclamationIcon className="h-5 w-5 text-amber-500" />
                        Lembretes e Alertas de RH
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        {/* Alertas de Aniversário */}
                        {birthdayAlerts.length > 0 && (
                            <div className="bg-pink-50/30 p-4 rounded-xl border border-pink-100/50">
                                <h4 className="font-bold text-pink-700 text-sm mb-3 flex items-center gap-1.5">
                                    🎂 Próximos Aniversários
                                </h4>
                                <ul className="space-y-3">
                                    {birthdayAlerts.map(({ employee, daysUntil, isToday, birthDateStr, age }) => (
                                        <li key={employee.id} className="flex justify-between items-center bg-white p-2.5 rounded-lg border border-pink-100/30 shadow-sm text-sm">
                                            <div>
                                                <span className="font-bold text-slate-800">{employee.name}</span>
                                                <span className="text-xs text-slate-500 ml-1">({age} anos • {birthDateStr})</span>
                                            </div>
                                            <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                                                isToday ? 'bg-pink-100 text-pink-700 animate-pulse' : 'bg-slate-100 text-slate-600'
                                            }`}>
                                                {isToday ? 'Faz aniversário hoje! 🎉' : `Em ${daysUntil} ${daysUntil === 1 ? 'dia' : 'dias'}`}
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}

                        {/* Alertas de Férias a Vencer */}
                        {vacationAlerts.length > 0 && (
                            <div className="bg-amber-50/30 p-4 rounded-xl border border-amber-100/50">
                                <h4 className="font-bold text-amber-700 text-sm mb-3 flex items-center gap-1.5">
                                    📅 Férias a Vencer / Vencidas
                                </h4>
                                <ul className="space-y-3">
                                    {vacationAlerts.map(({ employee, periodStr, daysRemaining, deadlineStr, daysToDeadline, isOverdue }) => (
                                        <li key={`${employee.id}-${periodStr}`} className="flex flex-col bg-white p-2.5 rounded-lg border border-amber-100/30 shadow-sm text-sm">
                                            <div className="flex justify-between items-start">
                                                <div>
                                                    <span className="font-bold text-slate-800">{employee.name}</span>
                                                    <span className="text-xs text-slate-500 block">Período Aquisitivo: {periodStr}</span>
                                                </div>
                                                <span className={`px-2 py-0.5 rounded-full text-xs font-bold shrink-0 ${
                                                    isOverdue ? 'bg-red-100 text-red-700 font-extrabold animate-pulse' : 'bg-amber-100 text-amber-700'
                                                }`}>
                                                    {isOverdue ? 'FÉRIAS VENCIDAS ⚠️' : `Vence em ${daysToDeadline} ${daysToDeadline === 1 ? 'dia' : 'dias'}`}
                                                </span>
                                            </div>
                                            <div className="mt-2 text-xs flex justify-between text-slate-600 border-t pt-1.5 border-dashed">
                                                <span>Dias em haver: <strong>{daysRemaining} dias</strong></span>
                                                <span>Prazo: {deadlineStr}</span>
                                            </div>
                                            <div className="mt-2.5 pt-2 border-t border-dashed border-slate-100 flex gap-2 justify-end">
                                                <button
                                                    onClick={() => onSelectEmployee?.(employee, 'hr')}
                                                    className="px-2.5 py-1 bg-slate-50 hover:bg-slate-100 text-slate-600 rounded text-xs font-bold transition border border-slate-200"
                                                >
                                                    Ver Detalhes
                                                </button>
                                                <button
                                                    onClick={() => handleSettlePeriod(employee, periodStr, daysRemaining)}
                                                    className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded text-xs font-bold transition border border-emerald-200"
                                                >
                                                    Quitar Período
                                                </button>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* Graphs / Lists could go here */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-100">
                <h3 className="font-bold text-slate-700 mb-4">Colaboradores em Férias</h3>
                {vacations.filter(v => {
                    if (v.status !== 'Gozada' && v.status !== 'Agendada' && v.status !== 'Programada') return false;
                    const todayStr = new Date().toISOString().split('T')[0];
                    return v.endDate >= todayStr;
                }).length > 0 ? (
                    <table className="w-full text-sm">
                        <thead className="text-left bg-slate-50 text-slate-500 uppercase text-xs">
                            <tr><th className="p-2">Colaborador</th><th className="p-2">Início</th><th className="p-2">Fim</th><th className="p-2">Status</th></tr>
                        </thead>
                        <tbody>
                            {vacations.filter(v => {
                                if (v.status !== 'Gozada' && v.status !== 'Agendada' && v.status !== 'Programada') return false;
                                const todayStr = new Date().toISOString().split('T')[0];
                                return v.endDate >= todayStr;
                            }).map(v => {
                                const emp = employees.find(e => e.id === v.employeeId);
                                return (
                                    <tr key={v.id} className="border-b">
                                        <td className="p-2 font-bold">{emp?.name || 'Desconhecido'}</td>
                                        <td className="p-2">{formatDbDate(v.startDate)}</td>
                                        <td className="p-2">{formatDbDate(v.endDate)}</td>
                                        <td className="p-2">
                                            <span className={`px-2 py-0.5 rounded text-xs font-bold border ${
                                                v.status === 'Gozada' 
                                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200' 
                                                    : 'bg-blue-50 text-blue-700 border-blue-200'
                                            }`}>
                                                {v.status === 'Gozada' ? 'Em Gozo' : 'Agendada'}
                                            </span>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                ) : <p className="text-slate-400">Ninguém em férias no momento.</p>}
            </div>
        </div>
    );
};


// ... StarRating Component (Same as before) ...
const StarRating: React.FC<{ score: number; onChange?: (score: number) => void; max?: number; readonly?: boolean }> = ({ score, onChange, max = 5, readonly = false }) => {
    return (
        <div className="flex space-x-1">
            {Array.from({ length: max }).map((_, i) => (
                <button
                    key={i}
                    type="button"
                    onClick={() => !readonly && onChange && onChange(i + 1)}
                    className={`${readonly ? 'cursor-default' : 'cursor-pointer hover:scale-110 transition-transform'}`}
                    disabled={readonly}
                >
                    <StarIcon
                        className={`h-6 w-6 ${i < score ? 'text-yellow-400 fill-current' : 'text-gray-300'}`}
                    />
                </button>
            ))}
        </div>
    );
};

// ... EmployeeCard Component (Same as before) ...
const EmployeeCard: React.FC<{ employee: Employee; onSelect: () => void; onDelete: () => void; evaluations: Evaluation[] }> = React.memo(({ employee, onSelect, onDelete, evaluations }) => {
    const employeeEvals = evaluations.filter(e => e.employeeId === employee.id).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const lastEvaluation = employeeEvals[0];
    const displayScore = lastEvaluation ? (lastEvaluation.totalScore / 5) : 0;

    return (
        <div className="bg-white rounded-xl shadow-sm hover:shadow-md transition-all border border-slate-100 p-4 flex items-center space-x-4 relative group">
            <div onClick={onSelect} className="flex-grow flex items-center space-x-4 cursor-pointer">
                <div className="h-16 w-16 rounded-full bg-slate-200 flex items-center justify-center overflow-hidden border-2 border-slate-100 shrink-0">
                    {employee.photoUrl ? (
                        <img src={employee.photoUrl} alt={employee.name} className="h-full w-full object-cover" loading="lazy" />
                    ) : (
                        <span className="text-2xl font-bold text-slate-400">{employee.name.charAt(0)}</span>
                    )}
                </div>
                <div className="flex-grow min-w-0">
                    <h3 className="font-bold text-slate-800 truncate">{employee.name}</h3>
                    <p className="text-sm text-slate-500 truncate">{employee.sector} • {employee.shift}</p>
                    {employee.jobTitle && <p className="text-xs text-slate-400 truncate">{employee.jobTitle}</p>}
                    <div className="flex items-center mt-1">
                        <StarIcon className="h-4 w-4 text-yellow-400 fill-current mr-1" />
                        <span className="font-bold text-slate-700">{displayScore.toFixed(1)}</span>
                        <span className="text-xs text-slate-400 ml-2">({employeeEvals.length} avaliações)</span>
                    </div>
                </div>
            </div>
            <div className="flex flex-col gap-2">
                <button onClick={onSelect} className="text-blue-500 hover:text-blue-700">
                    <ChartBarIcon className="h-6 w-6" />
                </button>
                <button
                    onClick={(e) => { e.stopPropagation(); onDelete(); }}
                    className="text-red-400 hover:text-red-600 opacity-0 group-hover:opacity-100 transition-opacity"
                    title="Excluir Funcionário"
                >
                    <TrashIcon className="h-5 w-5" />
                </button>
            </div>
        </div>
    );
});


const EmployeeDetailModal: React.FC<{
    employee: Employee;
    employees?: Employee[]; // Adicionado para buscar a foto do gestor
    onClose: () => void;
    onSave: () => void;
    onDelete: () => void;
    currentUser: User | null;
    readOnly?: boolean;
    initialTab?: 'profile' | 'responsibilities' | 'development' | 'hr' | 'epis' | 'evaluations' | 'documents' | 'tasks';
    orgUnits?: OrgUnit[];
    orgPositions?: OrgPosition[];
}> = ({ employee, employees = [], onClose, onSave, onDelete, currentUser, readOnly, initialTab = 'profile', orgUnits = [], orgPositions = [] }) => {
    // ... Copy existing implementation or use a placeholder if too long (I'll keep it shortened for this specific file write as the focus is Organograma)
    // To ensure I don't break existing features, I will replicate it or assume it's there. 
    // Given the previous step saw the full file, I will perform a full overwrite including the Modal code to be safe.

    const [activeTab, setActiveTab] = useState<'profile' | 'responsibilities' | 'development' | 'hr' | 'epis' | 'evaluations' | 'documents' | 'tasks'>(initialTab);
    const [empData, setEmpData] = useState<Employee>(employee);
    const [empEpiHistory, setEmpEpiHistory] = useState<EpiRequest[]>([]);
    const [epiHistFilter, setEpiHistFilter] = useState<'all' | 'entregue' | 'solicitado' | 'chegada'>('all');
    const [responsibilities, setResponsibilities] = useState<EmployeeResponsibility[]>([]);
    const [courses, setCourses] = useState<EmployeeCourse[]>([]);
    const [absences, setAbsences] = useState<EmployeeAbsence[]>([]);
    const [vacations, setVacations] = useState<EmployeeVacation[]>([]);
    const [empEngagement, setEmpEngagement] = useState<MonthlyEngagementSummary | null>(null);
    const [empBestRecords, setEmpBestRecords] = useState<PersonalBestRecord[]>([]);
    const [evaluations, setEvaluations] = useState<Evaluation[]>([]);
    const [kaizenTasks, setKaizenTasks] = useState<KaizenProblem[]>([]);
    const [newResp, setNewResp] = useState('');

    // Refs for file inputs to ensure reliable mobile triggering
    const profilePhotoInputRef = useRef<HTMLInputElement>(null);
    const courseFileInputRef = useRef<HTMLInputElement>(null);
    const absenceFileInputRef = useRef<HTMLInputElement>(null);
    const [newCourse, setNewCourse] = useState('');
    const [isUploading, setIsUploading] = useState(false); // New state for feedback
    const [isEvaluating, setIsEvaluating] = useState(false);
    const [evalScores, setEvalScores] = useState({ organization: 0, cleanliness: 0, effort: 0, communication: 0, improvement: 0 });
    const [evalNote, setEvalNote] = useState('');

    // Estados para Avaliação CHA (Conhecimento, Habilidade e Atitude)
    const [technicalEvaluations, setTechnicalEvaluations] = useState<TechnicalEvaluation[]>([]);
    const [activeEvalSubTab, setActiveEvalSubTab] = useState<'behavioral' | 'technical'>('behavioral');
    const [isEvaluatingTechnical, setIsEvaluatingTechnical] = useState(false);
    const [selectedTechEval, setSelectedTechEval] = useState<TechnicalEvaluation | null>(null);
    const [editingTechEvalId, setEditingTechEvalId] = useState<string | null>(null);
    const [evalWizardStep, setEvalWizardStep] = useState<number>(0);
    const [techEvalMonth, setTechEvalMonth] = useState<number>(1);
    const [techEvalDate, setTechEvalDate] = useState<string>(() => new Date().toISOString().split('T')[0]);
    const [techEvalMachineType, setTechEvalMachineType] = useState<string>('Geral (Trefila e Treliça)');
    const [techEvalAnswers, setTechEvalAnswers] = useState<Record<string, string>>({ q1: '', q2: '', q3: '', q4: '', q5: '' });
    const [techEvalScores, setTechEvalScores] = useState<Record<string, number>>({ q1: 0, q2: 0, q3: 0, q4: 0, q5: 0 });
    const [techEvalSkills, setTechEvalSkills] = useState<Record<string, number>>({ h1: 0, h2: 0, h3: 0, h4: 0 });
    const [techEvalAttitudes, setTechEvalAttitudes] = useState<Record<string, number>>({ a1: 0, a2: 0, a3: 0, a4: 0 });
    const [techEvalNote, setTechEvalNote] = useState('');
    const [techEvalEmployeeNote, setTechEvalEmployeeNote] = useState('');
    const [techEvalHabilidadeData, setTechEvalHabilidadeData] = useState<Record<string, { answer: 'Sim' | 'Não' | '', level?: string, reason?: string }>>({});
    const [techEvalAtitudeData, setTechEvalAtitudeData] = useState<Record<string, { answer: 'Sim' | 'Não' | '', level?: string, reason?: string }>>({});

    const shuffledTechQuestions = useMemo(() => {
        const unifiedQuestions = [
            ...TREFILA_QUESTIONS.map(q => ({ ...q, id: q.id.replace('q', 'q_tref_') })),
            ...TRELICA_QUESTIONS.map(q => ({ ...q, id: q.id.replace('q', 'q_trel_') }))
        ];
        
        // Misturar e pegar 5 perguntas aleatórias (sem duplicar) do pool total de 10
        const selected = unifiedQuestions.sort(() => Math.random() - 0.5).slice(0, 5);
        
        // Remapear para q1..q5 para que o resto do código funcione perfeitamente
        return selected.map((q, index) => ({
            ...q,
            id: `q${index + 1}`,
            options: [...q.options].sort(() => Math.random() - 0.5)
        }));
    }, [isEvaluatingTechnical]);

    // Documents State
    const [documents, setDocuments] = useState<EmployeeDocument[]>([]);

    // Development Form State
    const [newCourseData, setNewCourseData] = useState<{
        educationType: 'Escolaridade' | 'Graduação' | 'Pós-Graduação' | 'Técnico' | 'Curso Livre' | 'Certificação';
        courseName: string;
        institution: string;
        completionDate: string;
        workloadHours: string;
    }>({ educationType: 'Curso Livre', courseName: '', institution: '', completionDate: '', workloadHours: '' });
    const [courseFile, setCourseFile] = useState<File | null>(null);
    // HR Form State

    // HR Form State
    const [newAbsence, setNewAbsence] = useState<{
        type: string;
        startDate: string;
        endDate: string;
        reason: string;
        periodMode: 'full_day' | 'time';
        timeRange: string;
    }>({
        type: 'Falta Injustificada',
        startDate: '',
        endDate: '',
        reason: '',
        periodMode: 'full_day',
        timeRange: '',
    });
    const [editingAbsenceId, setEditingAbsenceId] = useState<string | null>(null);
    const [absenceFile, setAbsenceFile] = useState<File | null>(null);
    const periodsOptions = useMemo(() => getAvailablePeriods(employee.admissionDate), [employee.admissionDate]);
    const [newVacation, setNewVacation] = useState({ period: periodsOptions[0] || '', startDate: '', endDate: '', status: 'Agendada' });

    // Handlers for HR
    const handleAddAbsence = async () => {
        if (!newAbsence.startDate) {
            alert('Informe uma Data Início válida no formato DD/MM/AAAA.');
            return;
        }
        if (newAbsence.periodMode === 'time' && !newAbsence.timeRange.trim()) {
            alert('Informe o horário da inconsistência (ex: 07:30 às 10:00 ou 07:20).');
            return;
        }
        try {
            let attachmentUrl: string | null | undefined = undefined;

            if (absenceFile) {
                const fileName = `absences/${employee.id}_${Date.now()}_${absenceFile.name}`;
                attachmentUrl = await uploadFile('kb-files', fileName, absenceFile);
            }

            const finalReason = composeAbsenceReason(
                newAbsence.periodMode,
                newAbsence.timeRange,
                newAbsence.reason
            );

            if (editingAbsenceId) {
                const payload: any = {
                    type: newAbsence.type,
                    startDate: newAbsence.startDate,
                    endDate: newAbsence.endDate || null,
                    reason: finalReason,
                };
                if (attachmentUrl !== undefined) {
                    payload.attachmentUrl = attachmentUrl;
                }
                await updateItem('employee_absences', editingAbsenceId, payload);
                alert('Ausência atualizada com sucesso!');
                setEditingAbsenceId(null);
            } else {
                await insertItem('employee_absences', {
                    employeeId: employee.id,
                    type: newAbsence.type,
                    startDate: newAbsence.startDate,
                    endDate: newAbsence.endDate || null,
                    reason: finalReason,
                    attachmentUrl: attachmentUrl ?? null
                } as any);
                alert('Ausência registrada');
            }

            setNewAbsence({
                type: 'Falta Injustificada',
                startDate: '',
                endDate: '',
                reason: '',
                periodMode: 'full_day',
                timeRange: '',
            });
            setAbsenceFile(null);
            loadDetails();
        } catch (e) {
            console.error(e);
            alert('Erro ao salvar ausência. Verifique os dados informados.');
        }
    };

    const handleStartEditAbsence = (abs: EmployeeAbsence) => {
        const parsed = parseAbsenceReason(abs.reason);
        setEditingAbsenceId(abs.id);
        setNewAbsence({
            type: abs.type || 'Falta Injustificada',
            startDate: abs.startDate ? abs.startDate.split('T')[0] : '',
            endDate: abs.endDate ? abs.endDate.split('T')[0] : '',
            reason: parsed.cleanReason,
            periodMode: parsed.periodMode === 'time' ? 'time' : 'full_day',
            timeRange: parsed.periodMode === 'time' ? parsed.timeLabel : '',
        });
        setAbsenceFile(null);
    };

    const handleCancelEditAbsence = () => {
        setEditingAbsenceId(null);
        setNewAbsence({
            type: 'Falta Injustificada',
            startDate: '',
            endDate: '',
            reason: '',
            periodMode: 'full_day',
            timeRange: '',
        });
        setAbsenceFile(null);
    };

    const handleDeleteAbsence = async (id: string) => {
        if (!confirm('Excluir registro?')) return;
        await deleteItem('employee_absences', id);
        loadDetails();
    };

    const [vacationTargetDays, setVacationTargetDays] = useState<number | null>(null);
    const [editingVacationId, setEditingVacationId] = useState<string | null>(null);
    const vacationFormRef = useRef<HTMLDivElement | null>(null);

    const handleAddVacation = async () => {
        if (!newVacation.period) {
            alert('Selecione o Período Aquisitivo.');
            return;
        }
        if (!newVacation.startDate || !newVacation.endDate) {
            alert('Informe a Data Início e a Data Fim do gozo no formato DD/MM/AAAA.');
            return;
        }
        const days = getDurationDays(newVacation.startDate, newVacation.endDate);
        if (days <= 0) {
            alert('A Data Fim deve ser igual ou posterior à Data Início.');
            return;
        }
        if (days > 30) {
            if (!confirm(`Atenção: o período informado tem ${days} dias (acima de 30 dias CLT). Deseja salvar mesmo assim?`)) {
                return;
            }
        }
        try {
            if (editingVacationId) {
                await updateItem('employee_vacations', editingVacationId, {
                    period: newVacation.period,
                    startDate: newVacation.startDate,
                    endDate: newVacation.endDate,
                    status: newVacation.status || 'Agendada',
                } as any);
                alert('Férias atualizadas com sucesso!');
                setEditingVacationId(null);
            } else {
                await insertItem('employee_vacations', {
                    employeeId: employee.id,
                    period: newVacation.period,
                    startDate: newVacation.startDate,
                    endDate: newVacation.endDate,
                    status: newVacation.status || 'Agendada'
                } as any);
                alert('Férias registradas com sucesso!');
            }
            setNewVacation({ period: periodsOptions[0] || '', startDate: '', endDate: '', status: 'Agendada' });
            setVacationTargetDays(null);
            loadDetails();
            onSave();
        } catch (e) {
            console.error(e);
            alert('Erro ao salvar férias.');
        }
    };

    const handleStartEditVacation = (vac: EmployeeVacation) => {
        setEditingVacationId(vac.id);
        setVacationTargetDays(null);
        setNewVacation({
            period: vac.period || periodsOptions[0] || '',
            startDate: vac.startDate ? vac.startDate.split('T')[0] : '',
            endDate: vac.endDate ? vac.endDate.split('T')[0] : '',
            status: vac.status || 'Agendada',
        });
        vacationFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };

    const handleCancelEditVacation = () => {
        setEditingVacationId(null);
        setVacationTargetDays(null);
        setNewVacation({ period: periodsOptions[0] || '', startDate: '', endDate: '', status: 'Agendada' });
    };

    const handleDeleteVacation = async (id: string) => {
        if (!confirm('Excluir registro?')) return;
        await deleteItem('employee_vacations', id);
        if (editingVacationId === id) handleCancelEditVacation();
        loadDetails();
        onSave();
    };

    const handleUpdateVacationStatus = async (id: string, nextStatus: string) => {
        try {
            await updateItem('employee_vacations', id, { status: nextStatus } as any);
            loadDetails();
            onSave();
        } catch (e) {
            console.error(e);
            alert('Erro ao atualizar status das férias.');
        }
    };

    const handleQuickSellVacation = async (period: string, balance: number) => {
        const inputStr = prompt(
            `Vender / Receber dias restantes do Período ${period} (Abono Pecuniário).\nSaldo disponível em haver: ${balance} dias.\n\nQuantos dias serão vendidos/recebidos?`,
            String(balance)
        );
        if (inputStr === null) return;
        const sellDays = parseInt(inputStr.trim(), 10);
        if (isNaN(sellDays) || sellDays <= 0 || sellDays > balance) {
            alert(`Informe um número válido entre 1 e ${balance} dias.`);
            return;
        }
        try {
            const today = new Date();
            const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
            const end = new Date(start);
            end.setDate(start.getDate() + sellDays - 1);

            const startDateStr = toLocalIsoDate(start);
            const endDateStr = toLocalIsoDate(end);

            await insertItem('employee_vacations', {
                employeeId: employee.id,
                period,
                startDate: startDateStr,
                endDate: endDateStr,
                status: 'Vendida'
            } as any);

            const remainingAfter = balance - sellDays;
            alert(
                remainingAfter > 0
                    ? `${sellDays} dias registrados como Vendidos (Abono)! Ainda restam ${remainingAfter} dias em haver para o período ${period}.`
                    : `${sellDays} dias registrados como Vendidos (Abono)! Período ${period} totalmente quitado.`
            );
            loadDetails();
            onSave();
        } catch (e) {
            console.error(e);
            alert('Erro ao registrar venda/abono de férias.');
        }
    };

    const handleQuickSettleVacation = async (period: string, balance: number) => {
        if (!confirm(`Deseja marcar o saldo restante de ${balance} dias do período ${period} como QUITADO? Isso registrará férias gozadas de ${balance} dias.`)) {
            return;
        }
        try {
            const startYear = parseInt(period) || new Date().getFullYear();
            const start = new Date(startYear, 0, 1);
            const end = new Date(start);
            end.setDate(start.getDate() + balance - 1);

            const startDateStr = toLocalIsoDate(start);
            const endDateStr = toLocalIsoDate(end);

            await insertItem('employee_vacations', {
                employeeId: employee.id,
                period: period,
                startDate: startDateStr,
                endDate: endDateStr,
                status: 'Gozada'
            } as any);

            alert('Férias quitadas com sucesso!');
            loadDetails();
            onSave();
        } catch (e) {
            console.error(e);
            alert('Erro ao quitar férias.');
        }
    };

    const handlePrefillScheduleRemaining = (period: string, balance: number) => {
        setVacationTargetDays(balance);
        setNewVacation(prev => ({
            ...prev,
            period,
            status: 'Agendada',
            startDate: '',
            endDate: ''
        }));
        setTimeout(() => {
            vacationFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }, 50);
    };

    // Document Handlers
    const handleUploadDocument = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!e.target.files || e.target.files.length === 0) return;
        const file = e.target.files[0];

        try {
            // Upload to Supabase bucket 'kb-files'
            const fileName = `emp_docs/${employee.id}_${Date.now()}_${file.name}`;
            const publicUrl = await uploadFile('kb-files', fileName, file);

            if (publicUrl) {
                await insertItem('employee_documents', {
                    employeeId: employee.id,
                    title: file.name,
                    type: 'Documento', // Could be refined
                    url: publicUrl
                } as any);
                alert('Documento anexado com sucesso!');
                loadDetails();
            }
        } catch (error) {
            console.error(error);
            alert('Erro ao enviar arquivo. Verifique se o Bucket "kb-files" existe.');
        }
    };

    const handleDeleteDocument = async (id: string) => {
        if (!confirm('Remover este documento?')) return;
        await deleteItem('employee_documents', id);
        loadDetails();
    };

    const handleUpdatePhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (!e.target.files || e.target.files.length === 0) return;
        let file = e.target.files[0];

        setIsUploading(true);
        try {
            // Compress image if it's large
            if (file.size > 1024 * 1024) { // Only resize if > 1MB
                try {
                    file = await resizeImage(file);
                } catch (err) { console.error("Error resizing", err); }
            }

            const fileName = `avatars/${employee.id}_${Date.now()}_normalized.jpg`;
            const publicUrl = await uploadFile('kb-files', fileName, file);
            if (publicUrl) {
                // Force a query param to bust cache
                const urlWithCacheBust = `${publicUrl}?t=${Date.now()}`;
                const updated = await updateItem('employees', employee.id, { photoUrl: urlWithCacheBust });
                setEmpData({ ...empData, photoUrl: urlWithCacheBust });
                // Also update local list if possible? Ideally reloadData but we are in modal.
                // We'll trust onSave() or next reload.
                alert('Foto atualizada com sucesso!');
            }
        } catch (error) {
            console.error(error);
            alert('Erro ao atualizar foto. Tente uma imagem menor.');
        } finally {
            setIsUploading(false);
            // Clear input
            if (profilePhotoInputRef.current) profilePhotoInputRef.current.value = '';
        }
    };

    const handlePrintProfile = () => {
        // Simple print: open a new window with formatted content or use CSS print media queries on the modal
        // For simplicity, we'll suggest using browser print on a clean view, but opening a new window is cleaner
        window.print();
    };

    useEffect(() => { loadDetails(); }, [employee.id]);

    const loadDetails = async () => {
        try {
            const [resps, crs, abs, vacs, evals, techEvals] = await Promise.all([
                fetchByColumn<EmployeeResponsibility>('employee_responsibilities', 'employee_id', employee.id),
                fetchByColumn<EmployeeCourse>('employee_courses', 'employee_id', employee.id),
                fetchByColumn<EmployeeAbsence>('employee_absences', 'employee_id', employee.id),
                fetchByColumn<EmployeeVacation>('employee_vacations', 'employee_id', employee.id),
                fetchByColumn<Evaluation>('evaluations', 'employee_id', employee.id),
                fetchByColumn<TechnicalEvaluation>('technical_evaluations', 'employee_id', employee.id).catch(() => [])
            ]);
            setResponsibilities(resps);
            setCourses(crs);
            setAbsences(abs);
            setVacations(vacs);
            setTechnicalEvaluations(techEvals.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));

            // Fetch Documents
            const docs = await fetchByColumn<EmployeeDocument>('employee_documents', 'employee_id', employee.id);
            setDocuments(docs || []);

            // Load HR Data
            const absencesData = await fetchByColumn<EmployeeAbsence>('employee_absences', 'employee_id', employee.id);
            const vacationsData = await fetchByColumn<EmployeeVacation>('employee_vacations', 'employee_id', employee.id);
            if (absencesData) setAbsences(absencesData);
            if (vacationsData) setVacations(vacationsData);

            setEvaluations(evals.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()));

            // Fetch EPIs solicitados / entregues do colaborador para o Prontuário Digital
            try {
                const allEpis = await loadEpiRequests();
                const empNameNorm = (employee.name || '').trim().toLowerCase();
                const myEpis = allEpis
                    .filter(
                        (r) =>
                            (r.requestType || 'epi') === 'epi' &&
                            (r.employeeId === employee.id ||
                                (empNameNorm && (r.employeeName || '').trim().toLowerCase() === empNameNorm))
                    )
                    .sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime());
                setEmpEpiHistory(myEpis);
            } catch (epiErr) { console.error('Error fetching employee EPIs', epiErr); }

            // Fetch Kaizen Tasks
            try {
                const allProblems = await fetchTable<KaizenProblem>('kaizen_problems');
                const employeeTasks = allProblems.filter(p => {
                    const isResponsibleId = p.responsibleIds?.includes(employee.id);
                    const isResponsibleName = p.responsible && p.responsible.includes(employee.name); // Backward compatibility
                    return (isResponsibleId || isResponsibleName) && p.status !== 'Resolvido';
                });
                setKaizenTasks(employeeTasks);
            } catch (kErr) { console.error('Error fetching kaizen tasks', kErr); }

            // Engajamento no App + Melhor Recorde de Produção para o Prontuário
            try {
                const [allUsers, allLogs, allShifts, allOps] = await Promise.all([
                    fetchTable<User>('app_users'),
                    fetchTable<UserAccessLog>('user_access_logs'),
                    fetchTable<ShiftReport>('shift_reports').catch(() => []),
                    fetchTable<ProductionOrderData>('production_orders').catch(() => []),
                ]);
                const linkedUser = allUsers.find(
                    u =>
                        u.employeeId === employee.id ||
                        (u.username && employee.name && employee.name.toLowerCase().startsWith(u.username.toLowerCase()))
                );
                const empLogs = linkedUser
                    ? allLogs.filter(
                        l =>
                            l.userId === linkedUser.id ||
                            l.username?.toLowerCase() === linkedUser.username.toLowerCase()
                    )
                    : [];
                setEmpEngagement(computeMonthlyEngagement(empLogs, getCurrentMonthKey()));
                setEmpBestRecords(computeEmployeeBestRecords(employee.name, linkedUser?.username, allShifts, allOps));
            } catch {
                // ignore
            }

        } catch (e) {
            console.error("Error loading employee details", e);
        }
    };

    const handleUpdateProfile = async (e: React.FormEvent) => {
        e.preventDefault();
        try {
            await updateItem('employees', empData.id, empData);
            alert('Perfil atualizado!');
            onSave();
        } catch (error) { alert('Erro ao atualizar perfil.'); }
    };

    // ... Handlers for tabs ...
    const handleAddResponsibility = async () => {
        if (!newResp) return;
        try {
            const added = await insertItem<EmployeeResponsibility>('employee_responsibilities', {
                employeeId: employee.id, description: newResp, isCritical: false
            } as EmployeeResponsibility);
            setResponsibilities([...responsibilities, added]);
            setNewResp('');
        } catch (e) { alert('Erro ao adicionar'); }
    };

    const handleDeleteResponsibility = async (id: string) => {
        if (!confirm('Remover?')) return;
        await deleteItem('employee_responsibilities', id);
        setResponsibilities(responsibilities.filter(r => r.id !== id));
    };

    // Development Handlers
    const handleAddCourse = async () => {
        if (!newCourseData.courseName) return;
        try {
            let attachmentUrl = null;
            if (courseFile) {
                const fileName = `courses/${employee.id}_${Date.now()}_${courseFile.name}`;
                attachmentUrl = await uploadFile('kb-files', fileName, courseFile);
            }

            const added = await insertItem('employee_courses', {
                employeeId: employee.id,
                courseName: newCourseData.courseName,
                institution: newCourseData.institution,
                educationType: newCourseData.educationType,
                completionDate: newCourseData.completionDate || null,
                workloadHours: newCourseData.workloadHours ? parseFloat(newCourseData.workloadHours) : null,
                status: 'Concluído',
                attachmentUrl: attachmentUrl
            } as any);

            setCourses([...courses, added as EmployeeCourse]);
            alert('Qualificação adicionada!');
            setNewCourseData({ educationType: 'Curso Livre', courseName: '', institution: '', completionDate: '', workloadHours: '' });
            setCourseFile(null);
            loadDetails();
        } catch (e) {
            console.error(e);
            alert('Erro ao registrar curso. Verifique se executou o script SQL.');
        }
    };

    const handleDeleteCourse = async (id: string) => {
        if (!confirm('Remover esta qualificação?')) return;
        await deleteItem('employee_courses', id);
        loadDetails();
    };

    const handleSubmitEvaluation = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!currentUser) return;
        try {
            const newEval = await insertItem<Evaluation>('evaluations', {
                employeeId: employee.id,
                evaluator: currentUser.username,
                date: new Date().toISOString(),
                organizationScore: evalScores.organization,
                cleanlinessScore: evalScores.cleanliness,
                effortScore: evalScores.effort,
                communicationScore: evalScores.communication,
                improvementScore: evalScores.improvement,
                note: evalNote
            } as Evaluation);
            setEvaluations([newEval, ...evaluations]);
            setIsEvaluating(false);
            setEvalScores({ organization: 0, cleanliness: 0, effort: 0, communication: 0, improvement: 0 });
            setEvalNote('');
            alert('Avaliação salva!');
            onSave();
        } catch (e) { alert('Erro ao salvar avaliação'); }
    };

    const handleSubmitTechnicalEvaluation = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!currentUser) return;
        
        // Calculate average score of graded elements (CHA)
        // 5 knowledge, 5 skills, 11 attitudes = 21 elements
        const qSum = techEvalScores.q1 + techEvalScores.q2 + techEvalScores.q3 + techEvalScores.q4 + techEvalScores.q5;
        const conhecimentoScore = qSum; // qSum is max 50
        
        const hSum = Object.values(techEvalHabilidadeData).reduce((sum, item) => {
            if (item.level === 'Bom') return sum + 5;
            if (item.level === 'Médio') return sum + 2.5;
            return sum; // Ruim or Não = 0
        }, 0);
        
        const aSum = Object.values(techEvalAtitudeData).reduce((sum, item) => {
            if (item.level === 'Bom') return sum + (25 / 11);
            if (item.level === 'Médio') return sum + (12.5 / 11);
            return sum; // Ruim or Não = 0
        }, 0);
        
        const total = conhecimentoScore + hSum + aSum;

        try {
            const evalDataToSave = {
                employeeId: employee.id,
                evaluator: currentUser.username,
                date: new Date(techEvalDate).toISOString(),
                monthNum: techEvalMonth,
                machineType: techEvalMachineType,
                q1Answer: techEvalAnswers.q1,
                q1Score: techEvalScores.q1,
                q2Answer: techEvalAnswers.q2,
                q2Score: techEvalScores.q2,
                q3Answer: techEvalAnswers.q3,
                q3Score: techEvalScores.q3,
                q4Answer: techEvalAnswers.q4,
                q4Score: techEvalScores.q4,
                q5Answer: techEvalAnswers.q5,
                q5Score: techEvalScores.q5,
                h1Score: 0,
                h2Score: 0,
                h3Score: 0,
                h4Score: 0,
                habilidadeData: techEvalHabilidadeData,
                a1Score: 0,
                a2Score: 0,
                a3Score: 0,
                a4Score: 0,
                atitudeData: techEvalAtitudeData,
                totalScore: parseFloat(total.toFixed(2)),
                note: techEvalNote,
                employeeNote: techEvalEmployeeNote
            } as TechnicalEvaluation;

            let newEval: TechnicalEvaluation;

            if (editingTechEvalId) {
                newEval = await updateItem<TechnicalEvaluation>('technical_evaluations', editingTechEvalId, evalDataToSave);
                setTechnicalEvaluations(technicalEvaluations.map(e => e.id === editingTechEvalId ? newEval : e));
            } else {
                newEval = await insertItem<TechnicalEvaluation>('technical_evaluations', evalDataToSave);
                setTechnicalEvaluations([newEval, ...technicalEvaluations]);
            }

            setIsEvaluatingTechnical(false);
            setEditingTechEvalId(null);
            setTechEvalMonth(1);
            setTechEvalDate(new Date().toISOString().split('T')[0]);
            setTechEvalAnswers({ q1: '', q2: '', q3: '', q4: '', q5: '' });
            setTechEvalScores({ q1: 0, q2: 0, q3: 0, q4: 0, q5: 0 });
            setTechEvalHabilidadeData({});
            setTechEvalAtitudeData({});
            setTechEvalAttitudes({ a1: 0, a2: 0, a3: 0, a4: 0 });
            setTechEvalNote('');
            setTechEvalEmployeeNote('');
            setEvalWizardStep(0);
            alert('Avaliação de Conhecimento salva com sucesso!');
            loadDetails();
            onSave();
        } catch (e) {
            console.error('Error saving technical evaluation:', e);
            alert('Erro ao salvar avaliação.');
        }
    };

    const handleEditTechEval = (evalData: TechnicalEvaluation) => {
        setEditingTechEvalId(evalData.id);
        setTechEvalMonth(evalData.monthNum);
        setTechEvalDate(new Date(evalData.date).toISOString().split('T')[0]);
        setTechEvalMachineType(evalData.machineType as 'Trefila' | 'Treliça');
        setTechEvalAnswers({
            q1: evalData.q1Answer || '', q2: evalData.q2Answer || '', q3: evalData.q3Answer || '', q4: evalData.q4Answer || '', q5: evalData.q5Answer || ''
        });
        setTechEvalScores({
            q1: evalData.q1Score || 0, q2: evalData.q2Score || 0, q3: evalData.q3Score || 0, q4: evalData.q4Score || 0, q5: evalData.q5Score || 0
        });
        setTechEvalHabilidadeData(evalData.habilidadeData || {});
        setTechEvalAtitudeData(evalData.atitudeData || {});
        setTechEvalNote(evalData.note || '');
        
        setSelectedTechEval(null);
        setIsEvaluatingTechnical(true);
    };

    const handleDeleteTechnicalEvaluation = async (id: string) => {
        if (!confirm('Deseja realmente excluir esta avaliação técnica?')) return;
        try {
            await deleteItem('technical_evaluations', id);
            setTechnicalEvaluations(technicalEvaluations.filter(e => e.id !== id));
            alert('Avaliação técnica excluída!');
            loadDetails();
            onSave();
        } catch (e) {
            console.error(e);
            alert('Erro ao excluir avaliação técnica.');
        }
    };

    return (
        <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-0 print-modal-container">
            <div className="bg-white w-full h-full shadow-2xl flex flex-col overflow-hidden print-modal-content">
                <div className="bg-slate-50 p-6 border-b border-slate-200 flex justify-between items-start no-print">
                    <div className="flex items-center space-x-4">
                        <div className="h-20 w-20 rounded-full bg-slate-200 flex items-center justify-center overflow-hidden border-4 border-white shadow-sm relative group">
                            {empData.photoUrl ? <img src={empData.photoUrl} alt={empData.name} className={`h-full w-full object-cover transition-opacity ${isUploading ? 'opacity-50' : ''}`} /> : <span className="text-3xl font-bold text-slate-400">{empData.name.charAt(0)}</span>}

                            {/* Loading Spinner */}
                            {isUploading && (
                                <div className="absolute inset-0 flex items-center justify-center bg-black/40 z-20">
                                    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-white"></div>
                                </div>
                            )}

                            <div onClick={() => !readOnly && !isUploading && profilePhotoInputRef.current?.click()} className={`absolute inset-0 bg-black/30 flex items-center justify-center cursor-pointer transition ${readOnly ? 'hidden' : ''} ${isUploading ? 'hidden' : ''}`}>
                                <PencilIcon className="text-white h-6 w-6 opacity-70 hover:opacity-100" />
                                <input
                                    ref={profilePhotoInputRef}
                                    type="file"
                                    accept="image/*"
                                    capture="user"
                                    className="hidden"
                                    onChange={handleUpdatePhoto}
                                    disabled={readOnly || isUploading}
                                />
                            </div>
                        </div>
                        <div>
                            <h2 className="text-2xl font-bold text-slate-800">{empData.name}</h2>
                            <p className="text-slate-500">{empData.sector} • {empData.shift}</p>
                            <div className="flex space-x-2 mt-2">
                                <span className={`px-2 py-1 rounded-full text-xs font-semibold ${empData.active ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>{empData.active ? 'Ativo' : 'Inativo'}</span>
                            </div>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        <button onClick={handlePrintProfile} className="text-blue-400 hover:text-blue-600 p-2 rounded-full hover:bg-blue-50 transition" title="Imprimir Ficha">
                            <PrinterIcon className="h-5 w-5" />
                        </button>
                        {empData.orgPositionId && (
                            <button
                                onClick={() => { onClose(); onSave(); /* Signal parent to switch view? We can just tell the user to switch to Org Chart */ alert('Mude para a aba "Organograma" para visualizar este colaborador na hierarquia.'); }}
                                className="text-amber-500 hover:text-amber-600 p-2 rounded-full hover:bg-amber-50 transition"
                                title="Localizar no Organograma"
                            >
                                <ChartBarIcon className="h-5 w-5" />
                            </button>
                        )}
                        {!readOnly && (
                            <button onClick={onDelete} className="text-red-400 hover:text-red-600 p-2 rounded-full hover:bg-red-50 transition" title="Excluir Este Funcionário">
                                <TrashIcon className="h-5 w-5" />
                            </button>
                        )}
                        <button onClick={onClose} className="text-slate-400 hover:text-slate-600 p-2 rounded-full hover:bg-slate-200 transition">✕</button>
                    </div>
                </div>
                <div className="flex border-b border-slate-200 bg-white overflow-x-auto no-scrollbar no-print">
                    {[
                        { id: 'profile', label: 'Resumo / Perfil', icon: <UserIcon className="h-4 w-4" /> },
                        { id: 'responsibilities', label: 'Atribuições', icon: <DocumentTextIcon className="h-4 w-4" /> },
                        { id: 'development', label: 'Desenvolvimento', icon: <BookOpenIcon className="h-4 w-4" /> },
                        { id: 'hr', label: 'RH (Férias/Faltas)', icon: <ClockIcon className="h-4 w-4" /> },
                        { id: 'epis', label: 'EPIs', icon: <span className="text-sm">🦺</span> },
                        { id: 'documents', label: 'Documentos', icon: <DocumentTextIcon className="h-4 w-4" /> },
                        { id: 'evaluations', label: 'Avaliações', icon: <StarIcon className="h-4 w-4" /> },
                        { id: 'tasks', label: 'Pendências', icon: <CheckCircleIcon className="h-4 w-4" /> },
                    ].map(tab => (
                        <button key={tab.id} onClick={() => setActiveTab(tab.id as any)} className={`relative flex items-center space-x-2 px-6 py-4 text-sm font-medium transition-colors border-b-2 whitespace-nowrap ${activeTab === tab.id ? 'border-[#0F3F5C] text-[#0F3F5C] bg-slate-50' : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}>
                            {tab.icon} <span>{tab.label}</span>
                            {tab.id === 'tasks' && kaizenTasks.length > 0 && (
                                <span className="absolute top-2 right-2 flex h-3 w-3">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                                    <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500"></span>
                                </span>
                            )}
                        </button>
                    ))}
                </div>
                <div className="flex-grow overflow-y-auto p-6 bg-slate-50 print-section">
                    {activeTab === 'profile' && (
                        <form onSubmit={handleUpdateProfile} className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-100">
                                <h3 className="text-lg font-bold text-slate-800 mb-4 border-b pb-2">Dados Pessoais</h3>
                                <div className="space-y-4">
                                    <div><label className="block text-xs font-semibold text-slate-500 uppercase">Nome Completo</label><input type="text" disabled={readOnly} className="w-full mt-1 p-2 border rounded-lg disabled:bg-slate-100" value={empData.name} onChange={e => setEmpData({ ...empData, name: e.target.value })} /></div>
                                    <MobileFriendlyDateInput label="Data Nascimento" value={empData.birthDate} onChange={v => setEmpData({ ...empData, birthDate: v })} disabled={readOnly} />
                                    <div><label className="block text-xs font-semibold text-slate-500 uppercase">Estado Civil</label><select disabled={readOnly} className="w-full mt-1 p-2 border rounded-lg disabled:bg-slate-100" value={empData.maritalStatus || ''} onChange={e => setEmpData({ ...empData, maritalStatus: e.target.value })}><option value="">Selecione</option><option value="Solteiro(a)">Solteiro(a)</option><option value="Casado(a)">Casado(a)</option><option value="Divorciado(a)">Divorciado(a)</option></select></div>
                                    <div><label className="block text-xs font-semibold text-slate-500 uppercase">Filhos</label><input type="number" disabled={readOnly} className="w-full mt-1 p-2 border rounded-lg disabled:bg-slate-100" value={empData.childrenCount || 0} onChange={e => setEmpData({ ...empData, childrenCount: parseInt(e.target.value) })} /></div>
                                    <div><label className="block text-xs font-semibold text-slate-500 uppercase">Telefone / Contato</label><input type="text" disabled={readOnly} className="w-full mt-1 p-2 border rounded-lg disabled:bg-slate-100" value={empData.phone || ''} onChange={e => setEmpData({ ...empData, phone: e.target.value })} /></div>
                                </div>
                            </div>
                            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-100">
                                <h3 className="text-lg font-bold text-slate-800 mb-4 border-b pb-2">Dados Profissionais</h3>
                                <div className="space-y-4">
                                    {/* Link to Org Chart Position */}
                                    <div>
                                        <label className="block text-xs font-semibold text-slate-500 uppercase">Posição no Organograma (Vínculo Hierárquico)</label>
                                        <select
                                            disabled={readOnly}
                                            className="w-full mt-1 p-2 border rounded-lg disabled:bg-slate-100 bg-blue-50/50 font-bold text-[#0F3F5C]"
                                            value={empData.orgPositionId || ''}
                                            onChange={e => {
                                                const posId = e.target.value;
                                                const selectedPos = orgPositions.find(p => p.id === posId);
                                                const selectedUnit = orgUnits.find(u => u.id === selectedPos?.orgUnitId);

                                                setEmpData({
                                                    ...empData,
                                                    orgPositionId: posId || undefined,
                                                    jobTitle: selectedPos?.title || empData.jobTitle,
                                                    sector: selectedUnit?.name || empData.sector
                                                });
                                            }}
                                        >
                                            <option value="">Não Vinculado ao Organograma</option>
                                            {orgUnits.map(unit => (
                                                <optgroup key={unit.id} label={unit.name}>
                                                    {orgPositions.filter(p => p.orgUnitId === unit.id).map(p => (
                                                        <option key={p.id} value={p.id}>{p.title}</option>
                                                    ))}
                                                </optgroup>
                                            ))}
                                        </select>
                                        <p className="text-[10px] text-slate-400 mt-1 italic">* Ao selecionar uma posição, o Cargo e Setor serão atualizados automaticamente.</p>
                                    </div>

                                    {/* Job Description from OrgPosition */}
                                    {empData.orgPositionId && orgPositions.find(p => p.id === empData.orgPositionId)?.description && (
                                        <div className="bg-slate-50 p-4 rounded-lg border border-slate-200">
                                            <label className="block text-xs font-bold text-[#0F3F5C] uppercase mb-1 flex items-center gap-1">
                                                <DocumentTextIcon className="h-3 w-3" /> Descrição de Cargo (Organograma)
                                            </label>
                                            <div className="text-xs text-slate-600 whitespace-pre-wrap italic">
                                                {orgPositions.find(p => p.id === empData.orgPositionId)?.description}
                                            </div>
                                        </div>
                                    )}

                                    <div>
                                        <label className="block text-xs font-semibold text-slate-500 uppercase">Cargo / Função (Exibição)</label>
                                        <input type="text" disabled={readOnly} className="w-full mt-1 p-2 border rounded-lg disabled:bg-slate-100" value={empData.jobTitle || ''} onChange={e => setEmpData({ ...empData, jobTitle: e.target.value })} placeholder="Ex: Operador Trefila I" />
                                    </div>
                                    <MobileFriendlyDateInput label="Data Admissão" value={empData.admissionDate} onChange={v => setEmpData({ ...empData, admissionDate: v })} disabled={readOnly} />
                                    <div className="grid grid-cols-1 gap-4">
                                        <div>
                                            <label className="block text-xs font-semibold text-slate-500 uppercase">Setor (Exibição)</label>
                                            <input type="text" disabled={readOnly} className="w-full mt-1 p-2 border rounded-lg disabled:bg-slate-100" value={empData.sector} onChange={e => setEmpData({ ...empData, sector: e.target.value })} />
                                        </div>
                                        <div>
                                            <label className="block text-xs font-semibold text-slate-500 uppercase">Máquina Atribuída (Para Ordem de Produção)</label>
                                            <select
                                                disabled={readOnly}
                                                className="w-full mt-1 p-2 border rounded-lg disabled:bg-slate-100"
                                                value={empData.assignedMachine || ''}
                                                onChange={e => setEmpData({ ...empData, assignedMachine: e.target.value })}
                                            >
                                                <option value="">Sem máquina específica (Todas permitidas)</option>
                                                <option value="Trefila 1">Trefila 1</option>
                                                <option value="Trefila 2">Trefila 2</option>
                                                <option value="Treliça 1">Treliça 1</option>
                                                <option value="Treliça 2">Treliça 2</option>
                                                <option value="Malha 1">Malha 1</option>
                                                <option value="Malha 2">Malha 2</option>
                                            </select>
                                        </div>
                                    </div>
                                    {!readOnly && <div className="pt-4 flex justify-end"><button type="submit" className="bg-[#0F3F5C] text-white font-bold py-2 px-6 rounded-lg hover:bg-[#0A2A3D] transition">Salvar Alterações</button></div>}
                                </div>
                            </div>

                            {/* 🏆 Melhor Recorde Pessoal (Prontuário do Colaborador) */}
                            {empBestRecords.length > 0 && (
                                <div className="md:col-span-2 p-5 rounded-xl shadow-sm border border-amber-300 bg-gradient-to-r from-amber-50 to-yellow-50 space-y-3">
                                    <h3 className="text-base font-black text-amber-950 flex items-center gap-2 border-b border-amber-200 pb-2">
                                        <span>🏆 Melhor Recorde Pessoal em 1 Dia</span>
                                    </h3>
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                        {empBestRecords.map(rec => (
                                            <div
                                                key={rec.category}
                                                className="bg-white rounded-xl border border-amber-200 p-3.5 space-y-1.5 shadow-2xs"
                                            >
                                                <div className="flex items-center justify-between gap-2">
                                                    <span className="text-xs font-black uppercase text-slate-500">
                                                        {rec.emoji} {rec.category}
                                                    </span>
                                                    <span className="text-[11px] font-bold text-slate-400">
                                                        {rec.dateLabel}
                                                    </span>
                                                </div>
                                                <div className="text-xl font-black text-amber-700 tabular-nums">
                                                    {rec.value.toLocaleString('pt-BR')} <span className="text-xs font-bold">{rec.unit}</span>
                                                </div>
                                                {(rec.modelLabel || rec.sizeLabel) && (
                                                    <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                                                        {rec.modelLabel && (
                                                            <span className="px-2 py-0.5 rounded-md bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-black leading-snug">
                                                                {rec.modelLabel}
                                                            </span>
                                                        )}
                                                        {rec.sizeLabel && (
                                                            <span className="px-2 py-0.5 rounded-md bg-[#0F3F5C] text-white text-[11px] font-black">
                                                                📏 {rec.sizeLabel}
                                                            </span>
                                                        )}
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {/* Engajamento no App (Prontuário do Colaborador) */}
                            {empEngagement && (
                                <div className={`md:col-span-2 p-5 rounded-xl shadow-sm border space-y-3 ${empEngagement.overallTier.bgCls}`}>
                                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 pb-2.5">
                                        <div>
                                            <h3 className="text-base font-black text-slate-800 flex items-center gap-2">
                                                <span>📱 Engajamento no App ({formatMonthShort(empEngagement.month)})</span>
                                            </h3>
                                            <p className="text-xs text-slate-600 font-semibold">
                                                Meta: &lt; 1h Excelente • ~1h Bom • 2h+ Ruim
                                            </p>
                                        </div>
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="text-xs font-bold text-slate-700 bg-white px-2.5 py-1 rounded-lg border border-black/10">
                                                {empEngagement.activeDays} dia(s) • {empEngagement.totalAccesses} acesso(s) • {formatIntervalFriendly(empEngagement.avgIntervalMinutes)}
                                            </span>
                                            <span className={`px-3 py-1 rounded-full border text-xs font-black ${empEngagement.overallTier.badgeCls}`}>
                                                {empEngagement.overallTier.emoji} {empEngagement.overallTier.label}
                                            </span>
                                        </div>
                                    </div>

                                    {empEngagement.daily.length === 0 ? (
                                        <p className="text-xs text-slate-500 font-semibold">
                                            Nenhum acesso ao app registrado neste mês ainda.
                                        </p>
                                    ) : (
                                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-52 overflow-y-auto">
                                            {[...empEngagement.daily].reverse().map(d => (
                                                <div
                                                    key={d.dateKey}
                                                    className="bg-white rounded-lg border border-black/10 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                                                >
                                                    <div>
                                                        <div className="font-mono font-black text-slate-800">
                                                            {d.dateLabel} • {d.accesses}x
                                                        </div>
                                                        <div className="text-[10px] text-slate-500 font-semibold">
                                                            {formatIntervalFriendly(d.avgIntervalMinutes)}
                                                            {d.firstTime ? ` (${d.firstTime}${d.lastTime && d.lastTime !== d.firstTime ? `–${d.lastTime}` : ''})` : ''}
                                                        </div>
                                                    </div>
                                                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-black shrink-0 ${d.tier.badgeCls}`}>
                                                        {d.tier.emoji} {d.tier.shortLabel}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </form>
                    )}
                    {activeTab === 'responsibilities' && (
                        <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-100">
                            {!readOnly && <div className="flex gap-2 mb-6"><input className="flex-grow p-2 border rounded-lg" placeholder="Adicionar nova responsabilidade..." value={newResp} onChange={e => setNewResp(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleAddResponsibility()} /><button onClick={handleAddResponsibility} className="bg-green-600 text-white px-4 rounded-lg hover:bg-green-700">Adicionar</button></div>}
                            <ul className="space-y-2">{responsibilities.map(r => (<li key={r.id} className="flex items-center justify-between p-3 bg-slate-50 rounded-lg hover:bg-slate-100"><span className="text-slate-700">{r.description}</span>{!readOnly && <button onClick={() => handleDeleteResponsibility(r.id)} className="text-red-500 hover:text-red-700"><TrashIcon className="h-4 w-4" /></button>}</li>))} {responsibilities.length === 0 && <p className="text-slate-400 text-center py-4">Nenhuma atribuição cadastrada.</p>}</ul>
                        </div>
                    )}
                    {activeTab === 'development' && (
                        <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-100">
                            <h3 className="text-lg font-bold text-slate-800 mb-4 border-b pb-2 flex items-center gap-2">
                                <BookOpenIcon className="h-5 w-5 text-blue-500" />
                                Histórico Educacional e Cursos
                            </h3>
                            {!readOnly && (
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-6 bg-slate-50 p-4 rounded-lg">
                                    <div>
                                        <label className="text-xs font-bold text-slate-500">Tipo</label>
                                        <select
                                            className="w-full p-2 border rounded"
                                            value={newCourseData.educationType}
                                            onChange={e => setNewCourseData({ ...newCourseData, educationType: e.target.value as any })}
                                        >
                                            <option value="Escolaridade">Escolaridade Básica</option>
                                            <option value="Graduação">Graduação</option>
                                            <option value="Pós-Graduação">Pós-Graduação</option>
                                            <option value="Técnico">Curso Técnico</option>
                                            <option value="Curso Livre">Curso Livre / Treinamento</option>
                                            <option value="Certificação">Certificação</option>
                                        </select>
                                    </div>
                                    <div className="md:col-span-2">
                                        <label className="text-xs font-bold text-slate-500">Nome do Curso / Formação</label>
                                        <input className="w-full p-2 border rounded" placeholder="Ex: Engenharia de Produção, NR-12..." value={newCourseData.courseName} onChange={e => setNewCourseData({ ...newCourseData, courseName: e.target.value })} />
                                    </div>
                                    <div>
                                        <label className="text-xs font-bold text-slate-500">Instituição</label>
                                        <input className="w-full p-2 border rounded" placeholder="Ex: SENAI, USP..." value={newCourseData.institution} onChange={e => setNewCourseData({ ...newCourseData, institution: e.target.value })} />
                                    </div>

                                    <div>
                                        <MobileFriendlyDateInput label="Data Conclusão" value={newCourseData.completionDate} onChange={v => setNewCourseData({ ...newCourseData, completionDate: v })} disabled={readOnly} />
                                    </div>
                                    <div>
                                        <label className="text-xs font-bold text-slate-500">Carga Horária (h)</label>
                                        <input type="number" className="w-full p-2 border rounded" placeholder="Ex: 40" value={newCourseData.workloadHours} onChange={e => setNewCourseData({ ...newCourseData, workloadHours: e.target.value })} />
                                    </div>
                                    <div className="md:col-span-2">
                                        <label className="text-xs font-bold text-slate-500">Certificado (PDF/Img)</label>
                                        <input
                                            ref={courseFileInputRef}
                                            type="file"
                                            accept="image/*"
                                            capture="environment"
                                            className="hidden"
                                            onChange={(e) => setCourseFile(e.target.files ? e.target.files[0] : null)}
                                        />
                                        <button
                                            onClick={() => courseFileInputRef.current?.click()}
                                            className="w-full py-2 px-4 border border-dashed border-blue-300 rounded-lg text-blue-600 bg-blue-50 hover:bg-blue-100 text-xs font-bold flex items-center justify-center gap-2"
                                        >
                                            <DocumentTextIcon className="h-4 w-4" />
                                            {courseFile ? 'Arquivo Selecionado (Clique para alterar)' : 'Tirar Foto ou Escolher Arquivo'}
                                        </button>
                                    </div>
                                    <div className="flex items-end">
                                        <button onClick={handleAddCourse} className="w-full bg-blue-600 text-white font-bold py-2 rounded hover:bg-blue-700 transition">Adicionar Qualificação</button>
                                    </div>
                                </div>
                            )}

                            <div className="overflow-x-auto">
                                <table className="w-full text-sm text-left">
                                    <thead className="text-xs uppercase bg-slate-100 text-slate-600 font-bold">
                                        <tr>
                                            <th className="px-4 py-3">Tipo</th>
                                            <th className="px-4 py-3">Curso / Instituição</th>
                                            <th className="px-4 py-3">Conclusão</th>
                                            <th className="px-4 py-3 text-center">Certificado</th>
                                            <th className="px-4 py-3 text-center">Ações</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {courses.map(c => (
                                            <tr key={c.id} className="border-b hover:bg-slate-50">
                                                <td className="px-4 py-3">
                                                    <span className={`px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider ${c.educationType?.includes('Graduação') ? 'bg-purple-100 text-purple-700' :
                                                        c.educationType === 'Técnico' ? 'bg-orange-100 text-orange-700' :
                                                            'bg-slate-200 text-slate-700'
                                                        }`}>
                                                        {c.educationType || 'Curso'}
                                                    </span>
                                                </td>
                                                <td className="px-4 py-3">
                                                    <div className="font-bold text-slate-800">{c.courseName}</div>
                                                    <div className="text-xs text-slate-500">{c.institution} {c.workloadHours ? `• ${c.workloadHours}h` : ''}</div>
                                                </td>
                                                <td className="px-4 py-3 text-slate-600">
                                                    {c.completionDate ? new Date(c.completionDate).toLocaleDateString() : '-'}
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    {c.attachmentUrl ? (
                                                        <a href={c.attachmentUrl} target="_blank" rel="noopener noreferrer" className="text-blue-500 hover:underline flex items-center justify-center gap-1 text-xs font-bold">
                                                            <DocumentTextIcon className="h-4 w-4" /> Ver Anexo
                                                        </a>
                                                    ) : <span className="text-slate-300">-</span>}
                                                </td>
                                                <td className="px-4 py-3 text-center">
                                                    {!readOnly && <button onClick={() => handleDeleteCourse(c.id)} className="text-red-400 hover:text-red-600"><TrashIcon className="h-4 w-4" /></button>}
                                                </td>
                                            </tr>
                                        ))}
                                        {courses.length === 0 && <tr><td colSpan={5} className="p-4 text-center text-slate-400">Nenhum curso registrado.</td></tr>}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                    {activeTab === 'epis' && (() => {
                        const getStage = (r: EpiRequest) =>
                            r.status === 'entregue' || r.admStage === 'entregue'
                                ? 'entregue'
                                : r.admStage === 'solicitado'
                                    ? 'solicitado'
                                    : 'chegada';
                        const entregueList = empEpiHistory.filter((r) => getStage(r) === 'entregue');
                        const solicitadoList = empEpiHistory.filter((r) => getStage(r) === 'solicitado');
                        const chegadaList = empEpiHistory.filter((r) => getStage(r) === 'chegada');
                        const shown = empEpiHistory.filter((r) =>
                            epiHistFilter === 'all' ? true : getStage(r) === epiHistFilter
                        );
                        return (
                            <div className="space-y-4">
                                <div className="grid grid-cols-3 gap-3">
                                    <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-center">
                                        <div className="text-[10px] font-black uppercase text-emerald-700">✅ Entregues</div>
                                        <div className="text-2xl font-black text-emerald-800">{entregueList.length}</div>
                                    </div>
                                    <div className="bg-sky-50 border border-sky-200 rounded-xl p-3 text-center">
                                        <div className="text-[10px] font-black uppercase text-sky-700">📤 Solicitados (Segurança)</div>
                                        <div className="text-2xl font-black text-sky-800">{solicitadoList.length}</div>
                                    </div>
                                    <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-center">
                                        <div className="text-[10px] font-black uppercase text-amber-700">⏳ Aguardando Lote</div>
                                        <div className="text-2xl font-black text-amber-800">{chegadaList.length}</div>
                                    </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-1.5">
                                    {([
                                        { id: 'all', label: `Todos (${empEpiHistory.length})` },
                                        { id: 'entregue', label: `✅ Entregues (${entregueList.length})` },
                                        { id: 'solicitado', label: `📤 Solicitados (${solicitadoList.length})` },
                                        { id: 'chegada', label: `⏳ Pendentes (${chegadaList.length})` },
                                    ] as const).map((f) => (
                                        <button
                                            key={f.id}
                                            type="button"
                                            onClick={() => setEpiHistFilter(f.id)}
                                            className={`px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer ${
                                                epiHistFilter === f.id
                                                    ? 'bg-[#0F3F5C] text-white'
                                                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                                            }`}
                                        >
                                            {f.label}
                                        </button>
                                    ))}
                                </div>

                                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-sm">
                                    <table className="w-full text-xs">
                                        <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500">
                                            <tr>
                                                <th className="p-3 text-left">EPI / Item</th>
                                                <th className="p-3 text-center">Qtd / Tam.</th>
                                                <th className="p-3 text-center">Data Pedido</th>
                                                <th className="p-3 text-center">Situação</th>
                                                <th className="p-3 text-center">Data Entrega / Resp.</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                            {shown.length === 0 ? (
                                                <tr>
                                                    <td colSpan={5} className="p-6 text-center text-slate-400 font-semibold">
                                                        Nenhum registro de EPI encontrado para este colaborador.
                                                    </td>
                                                </tr>
                                            ) : (
                                                shown.map((req) => {
                                                    const st = getStage(req);
                                                    return (
                                                        <tr key={req.id} className="hover:bg-slate-50">
                                                            <td className="p-3 font-black text-slate-900">
                                                                🦺 {req.item}
                                                                {req.notes && (
                                                                    <div className="text-[10px] font-normal text-slate-500">{req.notes}</div>
                                                                )}
                                                            </td>
                                                            <td className="p-3 text-center font-bold text-slate-700">
                                                                {req.quantity}x {req.size ? `(${req.size})` : ''}
                                                            </td>
                                                            <td className="p-3 text-center text-slate-600 font-semibold">
                                                                {new Date(req.requestedAt).toLocaleDateString('pt-BR')}
                                                            </td>
                                                            <td className="p-3 text-center">
                                                                <span
                                                                    className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                                                        st === 'entregue'
                                                                            ? 'bg-emerald-100 text-emerald-800'
                                                                            : st === 'solicitado'
                                                                                ? 'bg-sky-100 text-sky-800'
                                                                                : 'bg-amber-100 text-amber-800'
                                                                    }`}
                                                                >
                                                                    {st === 'entregue'
                                                                        ? '✅ Entregue'
                                                                        : st === 'solicitado'
                                                                            ? '📤 Solicitado'
                                                                            : '⏳ Pendente'}
                                                                </span>
                                                            </td>
                                                            <td className="p-3 text-center text-slate-600 font-semibold">
                                                                {req.deliveredAt
                                                                    ? `${new Date(req.deliveredAt).toLocaleDateString('pt-BR')}${req.deliveredBy ? ` • ${req.deliveredBy}` : ''}`
                                                                    : req.admRequestedAt
                                                                        ? `Env. ${new Date(req.admRequestedAt).toLocaleDateString('pt-BR')}`
                                                                        : '—'}
                                                            </td>
                                                        </tr>
                                                    );
                                                })
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        );
                    })()}
                    {activeTab === 'evaluations' && (
                        <div className="space-y-6">
                            {/* TESTE DE CONHECIMENTO (CHA) */}
                            {(() => {
                                const liveCScore = techEvalScores.q1 + techEvalScores.q2 + techEvalScores.q3 + techEvalScores.q4 + techEvalScores.q5;
                                const liveHScore = Object.values(techEvalHabilidadeData).reduce((s: number, item: any) => s + (item.level === 'Bom' ? 5 : item.level === 'Médio' ? 2.5 : 0), 0);
                                const liveAScore = Object.values(techEvalAtitudeData).reduce((s: number, item: any) => s + (item.level === 'Bom' ? 25/11 : item.level === 'Médio' ? 12.5/11 : 0), 0);
                                const liveTotalScore = liveCScore + liveHScore + liveAScore;
                                return (
                                    <div className="space-y-6">
                                        {/* Caso 1: Criando/Editando Avaliação CHA */}
                                        {isEvaluatingTechnical && !readOnly && (
                                            <form onSubmit={handleSubmitTechnicalEvaluation} autoComplete="off" className="bg-white p-6 rounded-xl border border-blue-100 shadow-md space-y-6 no-print min-h-[500px] flex flex-col">
                                                <div className="flex justify-between items-center border-b pb-3">
                                                    <h4 className="font-black text-lg text-[#0F3F5C] uppercase tracking-tight">
                                                        Avaliação CHA
                                                        {evalWizardStep > 0 && <span className="ml-2 text-sm text-slate-400">Passo {evalWizardStep} de 8</span>}
                                                    </h4>
                                                    <button type="button" onClick={() => { setIsEvaluatingTechnical(false); setEvalWizardStep(0); }} className="text-slate-400 hover:text-slate-600 font-bold">✕</button>
                                                </div>

                                                {/* ProgressBar */}
                                                <div className="w-full bg-slate-100 rounded-full h-1.5 mb-4">
                                                    <div className="bg-blue-600 h-1.5 rounded-full transition-all duration-300" style={{ width: `${(evalWizardStep / 8) * 100}%` }}></div>
                                                </div>

                                                <div className="flex-grow">
                                                {evalWizardStep === 0 && (
                                                    <div className="space-y-6 animate-fadeIn">
                                                        <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100">
                                                            <h5 className="font-bold text-blue-800 text-sm mb-1">Configuração da Avaliação</h5>
                                                            <p className="text-xs text-blue-600">Confirme os dados abaixo antes de iniciar o questionário.</p>
                                                        </div>
                                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                                            <div>
                                                                <label className="block text-xs font-black text-slate-500 uppercase">Máquina / Posto de Trabalho</label>
                                                                <input
                                                                    type="text"
                                                                    disabled
                                                                    className="w-full mt-1 p-2 border rounded-lg bg-slate-200 text-slate-700 font-bold cursor-not-allowed"
                                                                    value="Geral (Trefila e Treliça)"
                                                                />
                                                            </div>
                                                            <div>
                                                                <label className="block text-xs font-black text-slate-500 uppercase">Mês de Referência</label>
                                                                <select
                                                                    disabled
                                                                    className="w-full mt-1 p-2 border rounded-lg bg-slate-200 text-slate-700 font-bold cursor-not-allowed"
                                                                    value={techEvalMonth}
                                                                    onChange={e => setTechEvalMonth(parseInt(e.target.value))}
                                                                >
                                                                    <option value={1}>1º Mês de Experiência</option>
                                                                    <option value={2}>2º Mês de Experiência</option>
                                                                    <option value={3}>3º Mês de Experiência</option>
                                                                </select>
                                                            </div>
                                                            <div>
                                                                <label className="block text-xs font-black text-slate-500 uppercase">Data do Teste</label>
                                                                <input
                                                                    type="date"
                                                                    required
                                                                    className="w-full mt-1 p-2 border rounded-lg bg-slate-50 text-slate-900 font-bold"
                                                                    value={techEvalDate}
                                                                    onChange={e => setTechEvalDate(e.target.value)}
                                                                />
                                                            </div>
                                                            <div>
                                                                <label className="block text-xs font-black text-slate-500 uppercase">Avaliador</label>
                                                                <input
                                                                    type="text"
                                                                    disabled
                                                                    className="w-full mt-1 p-2 border rounded-lg bg-slate-200 text-slate-700 font-bold cursor-not-allowed"
                                                                    value={currentUser?.username || ''}
                                                                />
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}

                                                {evalWizardStep >= 1 && evalWizardStep <= 5 && (() => {
                                                    const qIndex = evalWizardStep - 1;
                                                    const q = shuffledTechQuestions[qIndex];
                                                    if (!q) return null;
                                                    return (
                                                        <div className="space-y-6 animate-fadeIn">
                                                            <div className="flex items-center gap-2">
                                                                <span className="flex items-center justify-center bg-blue-100 text-[#0F3F5C] h-6 w-6 rounded-full font-black text-xs">C</span>
                                                                <h3 className="text-base font-black text-[#0F3F5C] uppercase tracking-wider">Avaliação de Conhecimento ({evalWizardStep}/5)</h3>
                                                            </div>
                                                            <div className="bg-slate-50 p-6 rounded-xl border border-slate-200/60 space-y-6 shadow-sm">
                                                                <div>
                                                                    <span className="text-[10px] font-black uppercase text-blue-700 tracking-wider block mb-2">{q.section}</span>
                                                                    <label className="text-lg font-black text-[#0F3F5C] block leading-tight">{q.text}</label>
                                                                </div>
                                                                <div className="space-y-3 mt-4">
                                                                    <label className="block text-xs font-black text-slate-500 uppercase tracking-wide">Sua Resposta:</label>
                                                                    <div className="grid grid-cols-1 gap-3">
                                                                        {q.options.map((optionText, optIdx) => {
                                                                            const isSelected = techEvalAnswers[q.id] === optionText;
                                                                            return (
                                                                                <label
                                                                                    key={optIdx}
                                                                                    className={`flex items-start gap-4 p-4 rounded-xl border text-sm font-bold cursor-pointer transition-all ${
                                                                                        isSelected
                                                                                            ? 'border-blue-500 bg-blue-50/50 text-blue-900 shadow-md ring-2 ring-blue-500/20'
                                                                                            : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                                                                                    }`}
                                                                                >
                                                                                    <input
                                                                                        type="radio"
                                                                                        name={`question_${q.id}`}
                                                                                        value={optionText}
                                                                                        className="mt-0.5 w-5 h-5 text-blue-600 focus:ring-blue-400"
                                                                                        checked={isSelected}
                                                                                        onChange={() => {
                                                                                            const newAnswers = { ...techEvalAnswers, [q.id]: optionText };
                                                                                            setTechEvalAnswers(newAnswers);
                                                                                            const isCorrect = optionText === q.correct;
                                                                                            setTechEvalScores({ ...techEvalScores, [q.id]: isCorrect ? 10 : 0 });
                                                                                        }}
                                                                                    />
                                                                                    <span className="leading-snug">{optionText}</span>
                                                                                </label>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                })()}

                                            {/* PILLAR 2: HABILIDADE */}
                                            {evalWizardStep === 6 && (
                                            <div className="space-y-4 pt-2 animate-fadeIn">
                                                <div className="flex items-center gap-2 mb-4">
                                                    <span className="flex items-center justify-center bg-green-100 text-green-700 h-6 w-6 rounded-full font-black text-xs">H</span>
                                                    <h3 className="text-base font-black text-green-700 uppercase tracking-wider">Avaliação de Habilidade (Prática Operacional)</h3>
                                                </div>
                                                <div className="bg-amber-50 p-3 rounded-lg border border-amber-200 text-amber-800 text-sm font-bold mb-4">
                                                    ⚠️ Esta etapa deve ser preenchida em conjunto (Operador + Encarregado).
                                                </div>
                                                
                                                {HABILIDADE_QUESTIONS.map(h => {
                                                    const currentData = techEvalHabilidadeData[h.id] || { answer: '' };
                                                    return (
                                                    <div key={h.id} className="bg-slate-50 p-4 rounded-xl border border-slate-200/60 flex flex-col gap-4">
                                                        <div>
                                                            <h5 className="font-bold text-slate-800 text-sm">{h.text}</h5>
                                                        </div>
                                                        <div className="flex flex-col gap-3">
                                                            <div className="flex items-center gap-4">
                                                                <label className="flex items-center gap-2 text-sm font-bold cursor-pointer">
                                                                    <input 
                                                                        type="radio" 
                                                                        name={`hab_${h.id}`} 
                                                                        checked={currentData.answer === 'Sim'} 
                                                                        onChange={() => setTechEvalHabilidadeData({...techEvalHabilidadeData, [h.id]: { answer: 'Sim', level: 'Médio' }})}
                                                                        className="text-green-600 focus:ring-green-400"
                                                                    />
                                                                    Sim
                                                                </label>
                                                                <label className="flex items-center gap-2 text-sm font-bold cursor-pointer">
                                                                    <input 
                                                                        type="radio" 
                                                                        name={`hab_${h.id}`} 
                                                                        checked={currentData.answer === 'Não'} 
                                                                        onChange={() => setTechEvalHabilidadeData({...techEvalHabilidadeData, [h.id]: { answer: 'Não', reason: '' }})}
                                                                        className="text-red-600 focus:ring-red-400"
                                                                    />
                                                                    Não
                                                                </label>
                                                            </div>
                                                            
                                                            {currentData.answer === 'Sim' && (
                                                                <div className="flex items-center gap-3 p-3 bg-white rounded-lg border border-slate-200">
                                                                    <label className="text-xs font-bold text-slate-500 uppercase">Classificação:</label>
                                                                    <select
                                                                        className="p-1.5 border rounded-lg bg-white font-extrabold text-green-700 text-sm"
                                                                        value={currentData.level || 'Médio'}
                                                                        onChange={e => setTechEvalHabilidadeData({...techEvalHabilidadeData, [h.id]: { ...currentData, level: e.target.value }})}
                                                                    >
                                                                        <option value="Bom">Bom</option>
                                                                        <option value="Médio">Médio</option>
                                                                        <option value="Ruim">Ruim</option>
                                                                    </select>
                                                                </div>
                                                            )}

                                                            {currentData.answer === 'Não' && (
                                                                <div className="flex flex-col gap-1 p-3 bg-white rounded-lg border border-slate-200">
                                                                    <label className="text-xs font-bold text-slate-500 uppercase">Por quê?</label>
                                                                    <input 
                                                                        type="text"
                                                                        placeholder="Descreva o motivo..."
                                                                        className="p-2 border rounded-lg text-sm w-full"
                                                                        value={currentData.reason || ''}
                                                                        onChange={e => setTechEvalHabilidadeData({...techEvalHabilidadeData, [h.id]: { ...currentData, reason: e.target.value }})}
                                                                    />
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                )})}
                                            </div>
                                            )}

                                            {/* PILLAR 3: ATITUDE */}
                                            {evalWizardStep === 7 && (
                                            <div className="space-y-4 pt-2 animate-fadeIn">
                                                <div className="flex items-center gap-2 mb-4">
                                                    <span className="flex items-center justify-center bg-purple-100 text-purple-700 h-6 w-6 rounded-full font-black text-xs">A</span>
                                                    <h3 className="text-base font-black text-purple-700 uppercase tracking-wider">Avaliação de Atitude (Comportamento)</h3>
                                                </div>
                                                <div className="bg-amber-50 p-3 rounded-lg border border-amber-200 text-amber-800 text-sm font-bold mb-4">
                                                    ⚠️ Esta etapa deve ser preenchida em conjunto (Operador + Encarregado).
                                                </div>

                                                {ATITUDE_CATEGORIES.map(category => (
                                                    <div key={category} className="bg-slate-50 p-4 rounded-xl border border-slate-200/60 flex flex-col gap-4">
                                                        <h5 className="font-bold text-slate-800 text-sm border-b pb-2">{category}</h5>
                                                        <div className="space-y-6">
                                                            {ATITUDE_QUESTIONS.filter(q => q.category === category).map(q => {
                                                                const currentData = techEvalAtitudeData[q.id] || { answer: '' };
                                                                return (
                                                                    <div key={q.id} className="flex flex-col gap-2">
                                                                        <span className="font-bold text-slate-700 text-xs">{q.text}</span>
                                                                        <div className="flex flex-col gap-3">
                                                                            <div className="flex items-center gap-4">
                                                                                <label className="flex items-center gap-2 text-sm font-bold cursor-pointer">
                                                                                    <input 
                                                                                        type="radio" 
                                                                                        name={`atit_${q.id}`} 
                                                                                        checked={currentData.answer === 'Sim'} 
                                                                                        onChange={() => setTechEvalAtitudeData({...techEvalAtitudeData, [q.id]: { answer: 'Sim', level: 'Médio' }})}
                                                                                        className="text-purple-600 focus:ring-purple-400"
                                                                                    />
                                                                                    Sim
                                                                                </label>
                                                                                <label className="flex items-center gap-2 text-sm font-bold cursor-pointer">
                                                                                    <input 
                                                                                        type="radio" 
                                                                                        name={`atit_${q.id}`} 
                                                                                        checked={currentData.answer === 'Não'} 
                                                                                        onChange={() => setTechEvalAtitudeData({...techEvalAtitudeData, [q.id]: { answer: 'Não', reason: '' }})}
                                                                                        className="text-red-600 focus:ring-red-400"
                                                                                    />
                                                                                    Não
                                                                                </label>
                                                                            </div>
                                                                            
                                                                            {currentData.answer === 'Sim' && (
                                                                                <div className="flex items-center gap-3 p-3 bg-white rounded-lg border border-slate-200">
                                                                                    <label className="text-xs font-bold text-slate-500 uppercase">Classificação:</label>
                                                                                    <select
                                                                                        className="p-1.5 border rounded-lg bg-white font-extrabold text-purple-700 text-sm"
                                                                                        value={currentData.level || 'Médio'}
                                                                                        onChange={e => setTechEvalAtitudeData({...techEvalAtitudeData, [q.id]: { ...currentData, level: e.target.value }})}
                                                                                    >
                                                                                        <option value="Bom">Bom</option>
                                                                                        <option value="Médio">Médio</option>
                                                                                        <option value="Ruim">Ruim</option>
                                                                                    </select>
                                                                                </div>
                                                                            )}

                                                                            {currentData.answer === 'Não' && (
                                                                                <div className="flex flex-col gap-1 p-3 bg-white rounded-lg border border-slate-200">
                                                                                    <label className="text-xs font-bold text-slate-500 uppercase">Por quê?</label>
                                                                                    <input 
                                                                                        type="text"
                                                                                        placeholder="Descreva o motivo..."
                                                                                        className="p-2 border rounded-lg text-sm w-full"
                                                                                        value={currentData.reason || ''}
                                                                                        onChange={e => setTechEvalAtitudeData({...techEvalAtitudeData, [q.id]: { ...currentData, reason: e.target.value }})}
                                                                                    />
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                )
                                                            })}
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                            )}

                                            {/* FEEDBACKS */}
                                            {evalWizardStep === 8 && (
                                            <div className="space-y-6 pt-2 animate-fadeIn">
                                                <div className="bg-blue-50/40 p-4 rounded-xl border border-blue-100/60 mb-4">
                                                    <h4 className="font-bold text-blue-900 text-sm mb-3 uppercase tracking-wider">Resumo Prévio da Avaliação</h4>
                                                    <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-center">
                                                        <div className="bg-white p-3 rounded-lg border shadow-sm">
                                                            <span className="text-[10px] font-bold text-blue-700 uppercase block">Conhecimento (C)</span>
                                                            <span className="text-xl font-black text-slate-800">{liveCScore.toFixed(1)} <span className="text-xs text-slate-400">/ 50</span></span>
                                                        </div>
                                                        <div className="bg-white p-3 rounded-lg border shadow-sm">
                                                            <span className="text-[10px] font-bold text-green-700 uppercase block">Habilidade (H)</span>
                                                            <span className="text-xl font-black text-slate-800">{liveHScore.toFixed(1)} <span className="text-xs text-slate-400">/ 25</span></span>
                                                        </div>
                                                        <div className="bg-white p-3 rounded-lg border shadow-sm">
                                                            <span className="text-[10px] font-bold text-purple-700 uppercase block">Atitude (A)</span>
                                                            <span className="text-xl font-black text-slate-800">{liveAScore.toFixed(1)} <span className="text-xs text-slate-400">/ 25</span></span>
                                                        </div>
                                                        <div className="bg-[#0F3F5C] p-3 rounded-lg border border-[#0A2A3D] shadow-sm">
                                                            <span className="text-[10px] font-bold text-blue-100 uppercase block">Nota Final</span>
                                                            <span className="text-xl font-black text-white">{liveTotalScore.toFixed(1)} <span className="text-xs text-blue-200">/ 100</span></span>
                                                        </div>
                                                    </div>
                                                </div>
                                                
                                                <div>
                                                    <label className="block text-xs font-black text-slate-500 uppercase">Considerações do Colaborador (Autoavaliação / Defesa)</label>
                                                    <textarea
                                                        required
                                                        className="w-full mt-1 p-3 border rounded-xl text-sm bg-white text-slate-900 font-medium shadow-sm"
                                                        placeholder="Espaço reservado para o colaborador relatar sua visão sobre o teste..."
                                                        rows={3}
                                                        value={techEvalEmployeeNote}
                                                        onChange={e => setTechEvalEmployeeNote(e.target.value)}
                                                    />
                                                </div>
                                                <div>
                                                    <label className="block text-xs font-black text-slate-500 uppercase">Parecer Geral / Observações do Gestor</label>
                                                    <textarea
                                                        required
                                                        className="w-full mt-1 p-2 border rounded-lg text-sm bg-white text-slate-900 font-medium"
                                                        placeholder="Descreva pontos positivos, potencial e feedbacks dados..."
                                                        rows={3}
                                                        value={techEvalNote}
                                                        onChange={e => setTechEvalNote(e.target.value)}
                                                    />
                                                </div>
                                            </div>
                                            )}
                                            
                                            </div> {/* End of flex-grow div */}

                                            <div className="flex justify-between items-center pt-4 border-t mt-auto">
                                                <button type="button" onClick={() => { setIsEvaluatingTechnical(false); setEvalWizardStep(0); }} className="px-5 py-2 text-slate-400 font-bold text-sm hover:text-slate-600">Cancelar</button>
                                                <div className="flex gap-3">
                                                    {evalWizardStep > 0 && (
                                                        <button type="button" onClick={() => setEvalWizardStep(s => s - 1)} className="px-5 py-2 border rounded-lg text-slate-600 font-bold text-sm hover:bg-slate-50">Anterior</button>
                                                    )}
                                                    {evalWizardStep < 8 ? (
                                                        <button type="button" onClick={() => setEvalWizardStep(s => s + 1)} className="px-6 py-2 bg-blue-600 text-white font-bold rounded-lg text-sm hover:bg-blue-700 transition shadow-md">Próxima</button>
                                                    ) : (
                                                        <button type="submit" className="px-6 py-2 bg-green-600 text-white font-black rounded-lg text-sm hover:bg-green-700 transition shadow-md">Concluir e Salvar</button>
                                                    )}
                                                </div>
                                            </div>
                                        </form>
                                    )}

                                    {/* Caso 2: Visualizando Resultados de um Teste CHA */}
                                    {selectedTechEval && (
                                        <div className="space-y-6" key={selectedTechEval?.id || 'visualizar'}>
                                            {/* Ações na tela (Voltar / Imprimir) */}
                                            <div className="flex justify-between items-center bg-white p-4 rounded-xl border border-slate-100 shadow-sm no-print">
                                                <div className="flex gap-3">
                                                    <button
                                                        onClick={() => setSelectedTechEval(null)}
                                                        className="flex items-center gap-1.5 px-4 py-2 border border-slate-200 rounded-lg text-slate-700 text-xs font-bold hover:bg-slate-50 transition"
                                                    >
                                                        <ArrowLeftIcon className="h-4 w-4" /> Voltar ao Histórico
                                                    </button>
                                                </div>
                                                <div className="flex gap-3">
                                                    {!readOnly && (
                                                        <button
                                                            onClick={() => handleEditTechEval(selectedTechEval)}
                                                            className="flex items-center gap-1.5 px-4 py-2 border border-blue-200 bg-blue-50 text-blue-700 rounded-lg text-xs font-bold hover:bg-blue-100 transition shadow-sm"
                                                        >
                                                            Editar Avaliação
                                                        </button>
                                                    )}
                                                    <button
                                                        onClick={() => window.print()}
                                                        className="flex items-center gap-1.5 px-5 py-2 bg-blue-600 text-white rounded-lg text-xs font-bold hover:bg-blue-700 transition shadow"
                                                    >
                                                        <PrinterIcon className="h-4 w-4" /> Imprimir Avaliação
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Painel de Visualização no Sistema */}
                                            <div className="bg-white p-6 rounded-xl border border-slate-100 shadow-md space-y-6 no-print">
                                                {/* Cabeçalho */}
                                                <div className="flex flex-col md:flex-row justify-between items-start md:items-center border-b pb-4 gap-4">
                                                    <div>
                                                        <div className="flex items-center gap-2">
                                                            <span className="text-xs font-black bg-blue-100 text-[#0F3F5C] px-2 py-0.5 rounded uppercase border border-blue-200">
                                                                Posto: {selectedTechEval.machineType}
                                                            </span>
                                                        </div>
                                                        <h4 className="text-xl font-black text-slate-800 mt-1">
                                                            {selectedTechEval.monthNum}º Mês de Experiência
                                                        </h4>
                                                        <p className="text-xs text-slate-500 font-semibold mt-1">
                                                            Avaliado por <strong className="text-slate-700">{selectedTechEval.evaluator}</strong> em {new Date(selectedTechEval.date).toLocaleDateString('pt-BR')}
                                                        </p>
                                                    </div>
                                                    <div className="text-right">
                                                        <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block">Média Geral CHA</span>
                                                        <div className="flex items-baseline justify-end gap-1 mt-1">
                                                            <span className={`text-4xl font-black ${selectedTechEval.totalScore >= 70 || (selectedTechEval.totalScore >= 7 && (!selectedTechEval.habilidadeData || Object.keys(selectedTechEval.habilidadeData).length === 0)) ? 'text-green-600' : selectedTechEval.totalScore >= 50 || (selectedTechEval.totalScore >= 5 && (!selectedTechEval.habilidadeData || Object.keys(selectedTechEval.habilidadeData).length === 0)) ? 'text-amber-500' : 'text-red-500'}`}>
                                                                {selectedTechEval.habilidadeData && Object.keys(selectedTechEval.habilidadeData).length > 0 
                                                                    ? selectedTechEval.totalScore.toFixed(1) 
                                                                    : (selectedTechEval.totalScore * 10).toFixed(1)}
                                                            </span>
                                                            <span className="text-slate-400 font-bold text-sm">/ 100</span>
                                                        </div>
                                                    </div>
                                                </div>

                                                {/* Dashboard Rápido de Notas CHA */}
                                                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                                                    {/* Conhecimento */}
                                                    {(() => {
                                                        const scores = [selectedTechEval.q1Score, selectedTechEval.q2Score, selectedTechEval.q3Score, selectedTechEval.q4Score, selectedTechEval.q5Score];
                                                        const avg = scores.reduce((a, b) => a + b, 0);
                                                        return (
                                                            <div className="bg-blue-50/40 p-4 rounded-xl border border-blue-100/60 text-center">
                                                                <span className="text-xs font-bold text-blue-700 uppercase block tracking-wider">C - Conhecimento</span>
                                                                <span className="text-2xl font-black text-blue-800 block mt-1">{avg.toFixed(1)} <strong className="text-xs text-blue-400 font-semibold">/ 50</strong></span>
                                                                <span className="text-[10px] text-slate-400 mt-1 block">Peso: 50%</span>
                                                            </div>
                                                        );
                                                    })()}

                                                    {/* Habilidade */}
                                                    {(() => {
                                                        const avg = selectedTechEval.habilidadeData && Object.keys(selectedTechEval.habilidadeData).length > 0 
                                                            ? Object.values(selectedTechEval.habilidadeData).reduce((s: number, item: any) => s + (item.level === 'Bom' ? 5 : item.level === 'Médio' ? 2.5 : 0), 0)
                                                            : ((selectedTechEval.h1Score + selectedTechEval.h2Score + selectedTechEval.h3Score + selectedTechEval.h4Score) / 4) * 2.5;
                                                        return (
                                                            <div className="bg-green-50/40 p-4 rounded-xl border border-green-100/60 text-center">
                                                                <span className="text-xs font-bold text-green-700 uppercase block tracking-wider">H - Habilidade</span>
                                                                <span className="text-2xl font-black text-green-800 block mt-1">{avg.toFixed(1)} <strong className="text-xs text-green-400 font-semibold">/ 25</strong></span>
                                                                <span className="text-[10px] text-slate-400 mt-1 block">Peso: 25%</span>
                                                            </div>
                                                        );
                                                    })()}

                                                    {/* Atitude */}
                                                    {(() => {
                                                        const avg = selectedTechEval.atitudeData && Object.keys(selectedTechEval.atitudeData).length > 0 
                                                            ? Object.values(selectedTechEval.atitudeData).reduce((s: number, item: any) => s + (item.level === 'Bom' ? 25/11 : item.level === 'Médio' ? 12.5/11 : 0), 0)
                                                            : ((selectedTechEval.a1Score + selectedTechEval.a2Score + selectedTechEval.a3Score + selectedTechEval.a4Score) / 4) * 2.5;
                                                        return (
                                                            <div className="bg-purple-50/40 p-4 rounded-xl border border-purple-100/60 text-center">
                                                                <span className="text-xs font-bold text-purple-700 uppercase block tracking-wider">A - Atitude</span>
                                                                <span className="text-2xl font-black text-purple-800 block mt-1">{avg.toFixed(1)} <strong className="text-xs text-purple-400 font-semibold">/ 25</strong></span>
                                                                <span className="text-[10px] text-slate-400 mt-1 block">Peso: 25%</span>
                                                            </div>
                                                        );
                                                    })()}
                                                </div>

                                                {/* Detalhes Conhecimento */}
                                                <div className="space-y-4">
                                                    <h5 className="font-black text-slate-800 text-sm uppercase tracking-wide border-b pb-1">1. Detalhamento - Conhecimento</h5>
                                                    {(selectedTechEval.machineType === 'Trefila' ? TREFILA_QUESTIONS : TRELICA_QUESTIONS).map((q, idx) => {
                                                        const answer = selectedTechEval[`${q.id}Answer` as keyof TechnicalEvaluation] || '';
                                                        const score = selectedTechEval[`${q.id}Score` as keyof TechnicalEvaluation] || 0;
                                                        return (
                                                            <div key={q.id} className="bg-slate-50 p-4 rounded-xl border border-slate-200/60 space-y-3">
                                                                <div>
                                                                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest block">{q.section}</span>
                                                                    <h6 className="font-bold text-slate-800 text-xs mt-0.5">{idx + 1}. {q.text}</h6>
                                                                </div>
                                                                
                                                                {/* Opções de Resposta em modo Leitura */}
                                                                <div className="grid grid-cols-1 gap-1.5 text-xs font-semibold">
                                                                    {q.options && q.options.map((opt, optIdx) => {
                                                                        const isSelected = answer === opt;
                                                                        const isCorrectOption = opt === q.correct;
                                                                        let itemClass = "bg-white border-slate-100 text-slate-600";
                                                                        if (isSelected) {
                                                                            itemClass = isCorrectOption 
                                                                                ? "bg-emerald-50 border-emerald-200 text-emerald-900 font-bold" 
                                                                                : "bg-red-50 border-red-200 text-red-900 font-bold";
                                                                        } else if (isCorrectOption && answer) {
                                                                            itemClass = "bg-emerald-50/20 border-emerald-100 text-emerald-800 border-dashed";
                                                                        }
                                                                        return (
                                                                            <div key={optIdx} className={`flex items-center gap-2 px-3 py-2 rounded-lg border ${itemClass}`}>
                                                                                <span className="h-4 w-4 shrink-0 flex items-center justify-center rounded-full border text-[9px] font-black uppercase">
                                                                                    {isSelected ? (isCorrectOption ? '✓' : '✕') : String.fromCharCode(65 + optIdx)}
                                                                                </span>
                                                                                <span>{opt}</span>
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                                
                                                                <div className="flex justify-between items-center text-xs pt-1 border-t border-slate-200/60">
                                                                    <span className="text-[10px] font-black uppercase tracking-tight">
                                                                        {answer === q.correct ? (
                                                                            <span className="text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-100">✓ Resposta Correta</span>
                                                                        ) : answer ? (
                                                                            <span className="text-red-600 bg-red-50 px-2 py-0.5 rounded border border-red-100">✕ Resposta Incorreta</span>
                                                                        ) : (
                                                                            <span className="text-slate-400 bg-slate-100 px-2 py-0.5 rounded border">Não Respondida</span>
                                                                        )}
                                                                    </span>
                                                                    <span className="font-extrabold text-slate-600">Nota: <strong className="text-slate-800 text-sm">{score}</strong> / 10</span>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>

                                                {/* Detalhes Habilidade */}
                                                <div className="space-y-3">
                                                    <h5 className="font-black text-slate-800 text-sm uppercase tracking-wide border-b pb-1">2. Detalhamento - Habilidade</h5>
                                                    {selectedTechEval.habilidadeData && Object.keys(selectedTechEval.habilidadeData).length > 0 ? (
                                                        <div className="space-y-2">
                                                            {HABILIDADE_QUESTIONS.map(q => {
                                                                const data = selectedTechEval.habilidadeData[q.id];
                                                                if (!data) return null;
                                                                return (
                                                                    <div key={q.id} className="bg-slate-50 p-3 rounded-lg border space-y-1">
                                                                        <span className="text-xs font-bold text-slate-700">{q.text}</span>
                                                                        <div className="flex gap-2 items-center">
                                                                            <span className={`text-[10px] px-2 py-0.5 rounded font-bold uppercase ${data.answer === 'Sim' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>{data.answer}</span>
                                                                            {data.answer === 'Sim' && <span className="text-xs text-slate-600 border px-2 py-0.5 rounded bg-white font-semibold">Nível: {data.level}</span>}
                                                                            {data.answer === 'Não' && <span className="text-xs text-slate-600 bg-white px-2 py-0.5 rounded border border-red-100 italic">Por quê: {data.reason || 'Não informado'}</span>}
                                                                        </div>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    ) : (
                                                        [
                                                            { key: 'h1', title: 'Setup e Ajustes da Máquina', val: selectedTechEval.h1Score },
                                                            { key: 'h2', title: 'Ritmo de Trabalho e Produtividade', val: selectedTechEval.h2Score },
                                                            { key: 'h3', title: 'Controle de Qualidade', val: selectedTechEval.h3Score },
                                                            { key: 'h4', title: 'Segurança Operacional', val: selectedTechEval.h4Score }
                                                        ].map(h => (
                                                            <div key={h.key} className="flex justify-between items-center bg-slate-50 p-3 rounded-lg border">
                                                                <span className="text-xs font-bold text-slate-700">{h.title}</span>
                                                                <span className="text-xs font-extrabold text-[#0F3F5C] bg-white px-3 py-1 rounded border">Nota: <strong className="text-sm font-black">{h.val}</strong> / 10</span>
                                                            </div>
                                                        ))
                                                    )}
                                                </div>

                                                {/* Detalhes Atitude */}
                                                <div className="space-y-3">
                                                    <h5 className="font-black text-slate-800 text-sm uppercase tracking-wide border-b pb-1">3. Detalhamento - Atitude</h5>
                                                    {selectedTechEval.atitudeData && Object.keys(selectedTechEval.atitudeData).length > 0 ? (
                                                        <div className="space-y-4">
                                                            {ATITUDE_CATEGORIES.map(category => (
                                                                <div key={category} className="bg-slate-50 p-3 rounded-lg border space-y-2">
                                                                    <span className="text-xs font-black text-slate-800 border-b pb-1 block mb-2">{category}</span>
                                                                    {ATITUDE_QUESTIONS.filter(q => q.category === category).map(q => {
                                                                        const data = selectedTechEval.atitudeData[q.id];
                                                                        if (!data) return null;
                                                                        return (
                                                                            <div key={q.id} className="flex flex-col gap-1">
                                                                                <span className="text-[11px] font-bold text-slate-700">{q.text}</span>
                                                                                <div className="flex gap-2 items-center">
                                                                                    <span className={`text-[10px] px-2 py-0.5 rounded font-bold uppercase ${data.answer === 'Sim' ? 'bg-purple-100 text-purple-800' : 'bg-red-100 text-red-800'}`}>{data.answer}</span>
                                                                                    {data.answer === 'Sim' && <span className="text-[11px] text-slate-600 border px-2 py-0.5 rounded bg-white font-semibold">Nível: {data.level}</span>}
                                                                                    {data.answer === 'Não' && <span className="text-[11px] text-slate-600 bg-white px-2 py-0.5 rounded border border-red-100 italic">Por quê: {data.reason || 'Não informado'}</span>}
                                                                                </div>
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        [
                                                            { key: 'a1', title: 'Organização e Limpeza (5S)', val: selectedTechEval.a1Score },
                                                            { key: 'a2', title: 'Assiduidade e Disciplina', val: selectedTechEval.a2Score },
                                                            { key: 'a3', title: 'Iniciativa e Melhoria Contínua', val: selectedTechEval.a3Score },
                                                            { key: 'a4', title: 'Trabalho em Equipe e Postura', val: selectedTechEval.a4Score }
                                                        ].map(a => (
                                                            <div key={a.key} className="flex justify-between items-center bg-slate-50 p-3 rounded-lg border">
                                                                <span className="text-xs font-bold text-slate-700">{a.title}</span>
                                                                <span className="text-xs font-extrabold text-purple-700 bg-white px-3 py-1 rounded border">Nota: <strong className="text-sm font-black">{a.val}</strong> / 10</span>
                                                            </div>
                                                        ))
                                                    )}
                                                </div>

                                                {/* Observações */}
                                                {selectedTechEval.note && (
                                                    <div className="bg-blue-50/20 border border-blue-100/50 p-4 rounded-xl">
                                                        <h5 className="text-xs font-black text-[#0F3F5C] uppercase tracking-wider mb-1">Comentários e Feedbacks do Gestor</h5>
                                                        <p className="text-slate-700 text-sm whitespace-pre-wrap font-medium italic">"{selectedTechEval.note}"</p>
                                                    </div>
                                                )}
                                            </div>

                                            {/* FOLHA DE IMPRESSÃO A4 (EXCLUSIVA PARA IMPRESSÃO) */}
                                            <div className="hidden print:block print:bg-slate-50 print:p-6 print:text-black print:overflow-visible text-slate-900 font-sans">
                                                {(() => {
                                                    const sumC = selectedTechEval.q1Score + selectedTechEval.q2Score + selectedTechEval.q3Score + selectedTechEval.q4Score + selectedTechEval.q5Score;
                                                    const sumH = selectedTechEval.habilidadeData && Object.keys(selectedTechEval.habilidadeData).length > 0
                                                        ? Object.values(selectedTechEval.habilidadeData).reduce((s: number, item: any) => {
                                                            if (item.level === 'Bom') return s + 5;
                                                            if (item.level === 'Médio') return s + 2.5;
                                                            return s;
                                                        }, 0)
                                                        : (((selectedTechEval.h1Score + selectedTechEval.h2Score + selectedTechEval.h3Score + selectedTechEval.h4Score) / 4) * 2.5);
                                                    const sumA = selectedTechEval.atitudeData && Object.keys(selectedTechEval.atitudeData).length > 0
                                                        ? Object.values(selectedTechEval.atitudeData).reduce((s: number, item: any) => {
                                                            if (item.level === 'Bom') return s + (25/11);
                                                            if (item.level === 'Médio') return s + (12.5/11);
                                                            return s;
                                                        }, 0)
                                                        : (((selectedTechEval.a1Score + selectedTechEval.a2Score + selectedTechEval.a3Score + selectedTechEval.a4Score) / 4) * 2.5);
                                                    const totalScore = selectedTechEval.habilidadeData && Object.keys(selectedTechEval.habilidadeData).length > 0 
                                                        ? selectedTechEval.totalScore
                                                        : (selectedTechEval.totalScore * 10);
                                                    
                                                    const questionsArr = selectedTechEval.machineType === 'Trefila' ? TREFILA_QUESTIONS : TRELICA_QUESTIONS;
                                                    
                                                    return (
                                                        <>
                                                            {/* Cabeçalho Infográfico */}
                                                            <div className="flex items-center justify-between bg-white rounded-2xl p-4 shadow-sm border border-slate-200 mb-6">
                                                                <div className="flex items-center gap-4">
                                                                    <div className="shrink-0 bg-slate-50 p-2 rounded-xl border border-slate-100">
                                                                        {/* Using next/image or standard img. We'll use standard img for print reliability */}
                                                                        <img src="/ita-acos-logo.png" alt="Ita Aços" className="h-10 w-auto object-contain print:h-12" />
                                                                    </div>
                                                                    <div>
                                                                        <h1 className="text-[14px] font-black tracking-tight uppercase text-slate-500">MSM - Gestão Inteligente de Produção</h1>
                                                                        <h2 className="text-[20px] font-black text-slate-800 uppercase tracking-widest mt-0.5">Relatório de Avaliação de Experiência</h2>
                                                                    </div>
                                                                </div>
                                                                <div className="flex items-center gap-3">
                                                                    <div className="flex flex-col text-right">
                                                                        <span className="text-base font-black text-slate-500 uppercase leading-tight">Média Geral</span>
                                                                    </div>
                                                                    <div className="relative w-20 h-20 flex items-center justify-center rounded-full border-[6px] border-emerald-500 bg-white shadow-sm z-10">
                                                                        <span className="text-2xl font-black text-slate-800">{totalScore.toFixed(1)}</span>
                                                                    </div>
                                                                </div>
                                                            </div>

                                                            {/* Fichas Informativas Topo */}
                                                            <div className="flex justify-between gap-4 mb-6">
                                                                <div className="flex-1 flex items-center gap-3 bg-white border border-slate-200 p-3 rounded-xl shadow-sm">
                                                                    {employee.photoUrl ? (
                                                                        <img src={employee.photoUrl} alt={employee.name} className="w-10 h-10 rounded-full object-cover border border-slate-200" />
                                                                    ) : (
                                                                        <div className="bg-blue-100 p-2 rounded-full text-blue-600"><UserIcon className="w-6 h-6" /></div>
                                                                    )}
                                                                    <div>
                                                                        <span className="text-[10px] font-bold text-slate-500 uppercase block">Colaborador Avaliado</span>
                                                                        <span className="text-sm font-black text-slate-800 truncate block max-w-[150px]">{employee.name}</span>
                                                                    </div>
                                                                </div>
                                                                <div className="flex-1 flex items-center gap-3 bg-white border border-slate-200 p-3 rounded-xl shadow-sm">
                                                                    {(() => {
                                                                        const evaluatorEmp = employees.find(e => e.name === selectedTechEval.evaluator) 
                                                                            || (currentUser?.username === selectedTechEval.evaluator ? employees.find(e => e.appUserId === currentUser.id) : null)
                                                                            || employees.find(e => e.name.toLowerCase().includes(selectedTechEval.evaluator.split(' ')[0].toLowerCase()));
                                                                        return evaluatorEmp?.photoUrl ? (
                                                                            <img src={evaluatorEmp.photoUrl} alt={selectedTechEval.evaluator} className="w-10 h-10 rounded-full object-cover border border-slate-200" />
                                                                        ) : (
                                                                            <div className="bg-emerald-100 p-2 rounded-full text-emerald-600"><UserIcon className="w-6 h-6" /></div>
                                                                        );
                                                                    })()}
                                                                    <div>
                                                                        <span className="text-[10px] font-bold text-slate-500 uppercase block">Gestor Avaliador</span>
                                                                        <span className="text-sm font-black text-slate-800 truncate block max-w-[150px]">{selectedTechEval.evaluator}</span>
                                                                    </div>
                                                                </div>
                                                                <div className="flex-1 flex items-center gap-3 bg-white border border-slate-200 p-3 rounded-xl shadow-sm">
                                                                    <div className="bg-orange-100 p-2 rounded-full text-orange-600"><ClockIcon className="w-6 h-6" /></div>
                                                                    <div>
                                                                        <span className="text-[10px] font-bold text-slate-500 uppercase block">Data e Período</span>
                                                                        <span className="text-sm font-black text-slate-800">{new Date(selectedTechEval.date).toLocaleDateString('pt-BR')} / {selectedTechEval.monthNum}º Mês</span>
                                                                    </div>
                                                                </div>
                                                            </div>

                                                            {/* 3 Colunas Principais */}
                                                            <div className="grid grid-cols-3 gap-4 mb-6" style={{ minHeight: '400px' }}>
                                                                {/* C - Conhecimento */}
                                                                <div className="border-[3px] border-blue-400 rounded-2xl bg-white flex flex-col overflow-hidden h-full">
                                                                    <div className="flex items-center gap-2 p-3 pb-0">
                                                                        <BookOpenIcon className="w-6 h-6 text-blue-500" />
                                                                        <h3 className="text-base font-black text-slate-800 uppercase">Conhecimento (C)</h3>
                                                                    </div>
                                                                    <div className="bg-slate-100 p-2 m-3 rounded-lg flex justify-between items-center mb-4 border border-slate-200">
                                                                        <div className="leading-tight">
                                                                            <span className="font-black text-base text-slate-800 block">C - DETALHADO</span>
                                                                            <span className="text-[9px] font-bold text-slate-600 uppercase tracking-widest">Conhecimento</span>
                                                                        </div>
                                                                        <div className="bg-blue-600 text-white px-3 py-1 rounded font-black text-lg">{sumC.toFixed(1)}<span className="text-xs opacity-80">/50</span></div>
                                                                    </div>
                                                                    <div className="px-3 pb-3 space-y-4 flex-1">
                                                                        {questionsArr.map((q, idx) => {
                                                                            const score = selectedTechEval[`q${idx+1}Score` as keyof TechnicalEvaluation] || 0;
                                                                            const answer = selectedTechEval[`q${idx+1}Answer` as keyof TechnicalEvaluation] || '';
                                                                            return (
                                                                                <div key={idx} className="flex gap-2 items-start border-b border-slate-100 pb-2">
                                                                                    <div className="text-emerald-500 mt-0.5 shrink-0"><CheckCircleIcon className="w-5 h-5" /></div>
                                                                                    <div className="flex-1">
                                                                                        <p className="text-[10px] font-bold text-slate-700 leading-tight mb-1">{q.text}</p>
                                                                                        <div className="mt-1.5 mb-2 space-y-1">
                                                                                            {q.options && q.options.map((opt, optIdx) => {
                                                                                                const isSelected = answer === opt;
                                                                                                const isCorrect = opt === q.correct;
                                                                                                let style = "text-slate-500 font-medium";
                                                                                                let mark = "[ ] ";
                                                                                                
                                                                                                if (isSelected) {
                                                                                                    style = isCorrect ? "text-emerald-800 font-black bg-emerald-50/80 px-1 py-0.5 rounded border border-emerald-200" : "text-red-800 font-black bg-red-50/80 px-1 py-0.5 rounded border border-red-200";
                                                                                                    mark = isCorrect ? "[✓] " : "[✕] ";
                                                                                                } else if (isCorrect) {
                                                                                                    style = "text-emerald-600 font-bold border-b border-dashed border-emerald-200";
                                                                                                }
                                                                                                
                                                                                                return (
                                                                                                    <div key={optIdx} className={`text-[9px] leading-tight ${style}`}>
                                                                                                        <span className="font-mono">{mark}</span>{opt}
                                                                                                    </div>
                                                                                                );
                                                                                            })}
                                                                                        </div>
                                                                                        <div className="h-1.5 w-full bg-slate-200 rounded-full mt-1 overflow-hidden">
                                                                                            <div className="h-full bg-emerald-500 rounded-full" style={{width: `${(score/10)*100}%`}}></div>
                                                                                        </div>
                                                                                        <div className="text-[9px] font-black text-slate-500 text-right mt-0.5">{score}/10</div>
                                                                                    </div>
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                </div>

                                                                {/* H - Habilidades */}
                                                                <div className="border-[3px] border-emerald-400 rounded-2xl bg-white flex flex-col overflow-hidden h-full">
                                                                    <div className="flex items-center gap-2 p-3 pb-0">
                                                                        <ChartBarIcon className="w-6 h-6 text-emerald-500" />
                                                                        <h3 className="text-base font-black text-slate-800 uppercase">Habilidades (H)</h3>
                                                                    </div>
                                                                    <div className="bg-slate-100 p-2 m-3 rounded-lg flex justify-between items-center mb-4 border border-slate-200">
                                                                        <div className="leading-tight">
                                                                            <span className="font-black text-base text-slate-800 block">H - DETALHADO</span>
                                                                            <span className="text-[9px] font-bold text-slate-600 uppercase tracking-widest">Habilidades</span>
                                                                        </div>
                                                                        <div className="bg-emerald-500 text-white px-3 py-1 rounded font-black text-lg">{sumH.toFixed(1)}<span className="text-xs opacity-80">/25</span></div>
                                                                    </div>
                                                                    <div className="px-3 pb-3 space-y-4 flex-1">
                                                                        {selectedTechEval.habilidadeData && Object.keys(selectedTechEval.habilidadeData).length > 0 ? (
                                                                            HABILIDADE_QUESTIONS.map(q => {
                                                                                const data = selectedTechEval.habilidadeData![q.id];
                                                                                if(!data) return null;
                                                                                return (
                                                                                    <div key={q.id} className="flex gap-2 items-center justify-between border-b border-slate-100 pb-2">
                                                                                        <p className="text-[10px] font-bold text-slate-700 leading-tight flex-1 pr-2">⚙️ {q.text}</p>
                                                                                        <div className="text-center shrink-0">
                                                                                            <span className="text-[10px] font-black uppercase text-emerald-700 block leading-none">{data.answer === 'Sim' ? data.level : 'Não'}</span>
                                                                                            <div className="flex text-yellow-400 mt-1">
                                                                                                {[1,2,3,4,5].map(star => (
                                                                                                    <StarIcon key={star} className={`w-3 h-3 ${data.level === 'Bom' || (data.level === 'Médio' && star <= 3) || (data.level === 'Ruim' && star <= 1) ? 'text-yellow-400 fill-yellow-400' : 'text-slate-200'}`} />
                                                                                                ))}
                                                                                            </div>
                                                                                        </div>
                                                                                    </div>
                                                                                );
                                                                            })
                                                                        ) : (
                                                                            <div className="text-[10px] text-slate-500">Dados antigos sem detalhamento.</div>
                                                                        )}
                                                                    </div>
                                                                </div>

                                                                {/* A - Atitudes */}
                                                                <div className="border-[3px] border-orange-400 rounded-2xl bg-white flex flex-col overflow-hidden h-full">
                                                                    <div className="flex items-center gap-2 p-3 pb-0">
                                                                        <UserGroupIcon className="w-6 h-6 text-orange-500" />
                                                                        <h3 className="text-base font-black text-slate-800 uppercase">Atitudes (A)</h3>
                                                                    </div>
                                                                    <div className="bg-slate-100 p-2 m-3 rounded-lg flex justify-between items-center mb-4 border border-slate-200">
                                                                        <div className="leading-tight">
                                                                            <span className="font-black text-base text-slate-800 block">A - DETALHADO</span>
                                                                            <span className="text-[9px] font-bold text-slate-600 uppercase tracking-widest">Atitudes</span>
                                                                        </div>
                                                                        <div className="bg-orange-500 text-white px-3 py-1 rounded font-black text-lg">{sumA.toFixed(1)}<span className="text-xs opacity-80">/25</span></div>
                                                                    </div>
                                                                    <div className="px-3 pb-3 space-y-4 flex-1 overflow-hidden">
                                                                        {selectedTechEval.atitudeData && Object.keys(selectedTechEval.atitudeData).length > 0 ? (
                                                                            ATITUDE_CATEGORIES.map((category) => (
                                                                                <div key={category} className="mb-2">
                                                                                    <span className="text-[9px] font-black text-slate-800 uppercase bg-slate-100 px-1 py-0.5 rounded block mb-1">{category}</span>
                                                                                    {ATITUDE_QUESTIONS.filter(q => q.category === category).map(q => {
                                                                                        const data = selectedTechEval.atitudeData![q.id];
                                                                                        if(!data) return null;
                                                                                        return (
                                                                                            <div key={q.id} className="flex gap-2 items-center justify-between border-b border-slate-100 pb-1 mb-1">
                                                                                                <p className="text-[9px] font-bold text-slate-600 leading-tight flex-1 pr-2">💡 {q.text}</p>
                                                                                                <div className="text-center shrink-0">
                                                                                                    <span className="text-[8px] font-black uppercase text-orange-600 block leading-none">{data.answer === 'Sim' ? data.level : 'Não'}</span>
                                                                                                    <div className="flex text-yellow-400 mt-0.5">
                                                                                                        {[1,2,3,4,5].map(star => (
                                                                                                            <StarIcon key={star} className={`w-2 h-2 ${data.level === 'Bom' || (data.level === 'Médio' && star <= 3) || (data.level === 'Ruim' && star <= 1) ? 'text-yellow-400 fill-yellow-400' : 'text-slate-200'}`} />
                                                                                                        ))}
                                                                                                    </div>
                                                                                                </div>
                                                                                            </div>
                                                                                        );
                                                                                    })}
                                                                                </div>
                                                                            ))
                                                                        ) : (
                                                                            <div className="text-[10px] text-slate-500">Dados antigos sem detalhamento.</div>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            </div>

                                                            {/* Considerações e Parecer Footer */}
                                                            <div className="flex justify-between gap-4 mt-auto relative">
                                                                <div className="border-[2px] border-blue-400 rounded-2xl py-3 px-6 bg-white w-full shadow-sm">
                                                                    <span className="font-black text-slate-800 uppercase text-[10px] block mb-1">CONSIDERAÇÕES DO COLABORADOR:</span>
                                                                    <span className="text-xs text-slate-600 italic">"{selectedTechEval.employeeNote || 'Sem considerações.'}"</span>
                                                                </div>
                                                                <div className="border-[2px] border-orange-400 rounded-2xl py-3 px-6 bg-white w-full shadow-sm">
                                                                    <span className="font-black text-slate-800 uppercase text-[10px] block mb-1">PARECER GERAL DO GESTOR:</span>
                                                                    <span className="text-xs text-slate-600 italic">"{selectedTechEval.note || 'Sem parecer final registrado.'}"</span>
                                                                </div>
                                                            </div>

                                                            {/* Assinaturas */}
                                                            <div className="grid grid-cols-2 gap-8 text-center text-[10px] pt-12 mt-8">
                                                                <div className="flex flex-col items-center">
                                                                    <div className="w-64 border-b border-slate-400 mb-1"></div>
                                                                    <span className="font-bold text-slate-600 uppercase tracking-wider">Assinatura do Avaliador</span>
                                                                    <span className="text-[9px] text-slate-400 font-semibold">({selectedTechEval.evaluator})</span>
                                                                </div>
                                                                <div className="flex flex-col items-center">
                                                                    <div className="w-64 border-b border-slate-400 mb-1"></div>
                                                                    <span className="font-bold text-slate-600 uppercase tracking-wider">Assinatura do Colaborador</span>
                                                                    <span className="text-[9px] text-slate-400 font-semibold">({employee.name})</span>
                                                                </div>
                                                            </div>
                                                        </>
                                                    );
                                                })()}
                                            </div>
                                        </div>
                                    )}

                                    {/* Caso 3: Listagem Histórica dos Testes */}
                                    {!isEvaluatingTechnical && !selectedTechEval && (
                                        <div className="space-y-4 no-print">
                                            <div className="space-y-3">
                                                {[1, 2, 3].map(monthNum => {
                                                    const existingTest = technicalEvaluations.find(ev => ev.monthNum === monthNum);
                                                    
                                                    if (existingTest) {
                                                        return (
                                                            <div key={`test-done-${monthNum}`} className="bg-white p-4 rounded-xl border border-emerald-100 shadow-sm flex justify-between items-center hover:bg-slate-50/50 transition">
                                                                <div>
                                                                    <div className="flex items-center gap-2">
                                                                        <h5 className="font-black text-slate-800 text-sm uppercase">Teste de Conhecimento: {existingTest.monthNum}º Mês</h5>
                                                                        <span className="text-[9px] font-bold bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded border border-emerald-200">
                                                                            Concluído - {existingTest.machineType}
                                                                        </span>
                                                                    </div>
                                                                    <p className="text-xs text-slate-500 mt-0.5">
                                                                        Avaliado por <strong className="text-slate-700">{existingTest.evaluator}</strong> em {new Date(existingTest.date).toLocaleDateString()}
                                                                    </p>
                                                                </div>
                                                                <div className="flex items-center gap-4">
                                                                    <div className="text-right">
                                                                        <span className="text-[10px] text-slate-400 uppercase tracking-wider font-bold block">Nota Final</span>
                                                                        <span className={`text-base font-black ${existingTest.totalScore >= 7 ? 'text-green-600' : existingTest.totalScore >= 5 ? 'text-amber-500' : 'text-red-500'}`}>
                                                                            {existingTest.totalScore.toFixed(1)} <strong className="text-[10px] text-slate-400 font-bold">/10</strong>
                                                                        </span>
                                                                    </div>
                                                                    <div className="flex gap-2">
                                                                        <button
                                                                            onClick={() => setSelectedTechEval({ ...existingTest, habilidadeData: existingTest.habilidadeData ?? {}, atitudeData: existingTest.atitudeData ?? {} })}
                                                                            className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 border text-slate-700 font-bold rounded-lg text-xs transition"
                                                                        >
                                                                            📂 Visualizar
                                                                        </button>
                                                                        {!readOnly && (
                                                                            <button
                                                                                onClick={() => handleDeleteTechnicalEvaluation(existingTest.id)}
                                                                                className="p-1.5 hover:bg-red-50 text-red-500 hover:text-red-600 rounded-lg transition"
                                                                                title="Excluir Teste"
                                                                            >
                                                                                <TrashIcon className="h-4.5 w-4.5" />
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        );
                                                    }

                                                    // Pendente
                                                    let dueDateStr = '';
                                                    let isOverdue = false;
                                                    if (employee.admissionDate) {
                                                        const parts = employee.admissionDate.split('-');
                                                        if (parts.length === 3) {
                                                            const d = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
                                                            d.setDate(d.getDate() + (monthNum * 30));
                                                            dueDateStr = d.toLocaleDateString();
                                                            isOverdue = d < new Date();
                                                        }
                                                    }

                                                    return (
                                                        <div key={`test-pending-${monthNum}`} className="bg-slate-50 p-4 rounded-xl border border-slate-200 border-dashed flex justify-between items-center">
                                                            <div>
                                                                <div className="flex items-center gap-2">
                                                                    <h5 className="font-bold text-slate-500 text-sm uppercase">Teste de Conhecimento: {monthNum}º Mês</h5>
                                                                    <span className="text-[9px] font-bold bg-amber-100 text-amber-700 px-2 py-0.5 rounded border border-amber-200 uppercase">
                                                                        Pendente
                                                                    </span>
                                                                </div>
                                                                {dueDateStr ? (
                                                                    <p className={`text-xs mt-0.5 font-semibold ${isOverdue ? 'text-red-500' : 'text-slate-500'}`}>
                                                                        Vence em: {dueDateStr} {isOverdue && '(Atrasado)'}
                                                                    </p>
                                                                ) : (
                                                                    <p className="text-xs text-slate-400 mt-0.5">Defina a data de admissão no perfil para calcular prazos</p>
                                                                )}
                                                            </div>
                                                            {!readOnly && (
                                                                <button
                                                                    onClick={() => {
                                                                        setTechEvalMachineType('Geral (Trefila e Treliça)');
                                                                        setEditingTechEvalId(null);
                                                                        setIsEvaluatingTechnical(true);
                                                                        setTechEvalMonth(monthNum);
                                                                        setTechEvalDate(new Date().toISOString().split('T')[0]);
                                                                        setTechEvalAnswers({ q1: '', q2: '', q3: '', q4: '', q5: '' });
                                                                        setTechEvalScores({ q1: 0, q2: 0, q3: 0, q4: 0, q5: 0 });
                                                                        setTechEvalSkills({ h1: 0, h2: 0, h3: 0, h4: 0 });
                                                                        setTechEvalAttitudes({ a1: 0, a2: 0, a3: 0, a4: 0 });
                                                                        setTechEvalNote('');
                                                                        setTechEvalEmployeeNote('');
                                                                    }}
                                                                    className="px-4 py-2 bg-[#0F3F5C] text-white font-bold rounded-lg text-xs hover:bg-[#0A2A3D] transition shadow"
                                                                >
                                                                    + Realizar Teste
                                                                </button>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )})()}
                        </div>
                    )}
                    {activeTab === 'hr' && (
                        <div className="space-y-6">
                            {/* Ausências / Faltas */}
                            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-100">
                                <h3 className="text-lg font-bold text-slate-800 mb-4 border-b pb-2 flex items-center gap-2">
                                    <ExclamationIcon className="h-5 w-5 text-red-500" />
                                    Registro de Ausências e Faltas
                                </h3>
                                {!readOnly && (
                                    <div className={`grid grid-cols-1 md:grid-cols-4 gap-4 mb-4 p-4 rounded-lg border ${editingAbsenceId ? 'bg-sky-50 border-sky-300' : 'bg-slate-50 border-transparent'}`}>
                                        {editingAbsenceId && (
                                            <div className="md:col-span-4 flex items-center justify-between text-xs font-black text-[#0F3F5C]">
                                                <span>✏️ Editando registro de ausência</span>
                                                <button
                                                    type="button"
                                                    onClick={handleCancelEditAbsence}
                                                    className="text-slate-500 hover:text-slate-800 underline cursor-pointer"
                                                >
                                                    Cancelar edição
                                                </button>
                                            </div>
                                        )}
                                        <div>
                                            <label className="text-xs font-bold text-slate-500">Tipo</label>
                                            <select className="w-full p-2 border rounded bg-white" value={newAbsence.type} onChange={e => setNewAbsence({ ...newAbsence, type: e.target.value })}>
                                                <option value="Falta Injustificada">Falta Injustificada</option>
                                                <option value="Atestado Médico">Atestado Médico</option>
                                                <option value="Declaração">Declaração</option>
                                                <option value="Atraso">Atraso</option>
                                                <option value="Licença">Licença</option>
                                                <option value="Suspensão">Suspensão</option>
                                                <option value="Outros">Outros</option>
                                            </select>
                                        </div>
                                        <div>
                                            <MobileFriendlyDateInput label="Data Início" value={newAbsence.startDate} onChange={v => setNewAbsence({ ...newAbsence, startDate: v })} disabled={readOnly} />
                                        </div>
                                        <div>
                                            <MobileFriendlyDateInput label="Data Fim (Opcional)" value={newAbsence.endDate} onChange={v => setNewAbsence({ ...newAbsence, endDate: v })} disabled={readOnly} />
                                        </div>
                                        <div className="flex flex-col justify-end gap-1.5">
                                            <button
                                                type="button"
                                                onClick={handleAddAbsence}
                                                className={`text-white font-bold py-2 px-4 rounded transition cursor-pointer ${editingAbsenceId ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'}`}
                                            >
                                                {editingAbsenceId ? 'Salvar Alteração' : 'Registrar Ausência'}
                                            </button>
                                        </div>
                                        <div className="md:col-span-2">
                                            <label className="text-xs font-bold text-slate-500 block mb-1">Duração / Horário *</label>
                                            <div className="flex items-center gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => setNewAbsence({ ...newAbsence, periodMode: 'full_day', timeRange: '' })}
                                                    className={`px-3 py-2 rounded-lg text-xs font-black border transition cursor-pointer ${
                                                        newAbsence.periodMode === 'full_day'
                                                            ? 'bg-[#0F3F5C] text-white border-[#0F3F5C]'
                                                            : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                                                    }`}
                                                >
                                                    ☀️ Dia todo
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setNewAbsence({ ...newAbsence, periodMode: 'time' })}
                                                    className={`px-3 py-2 rounded-lg text-xs font-black border transition cursor-pointer ${
                                                        newAbsence.periodMode === 'time'
                                                            ? 'bg-amber-500 text-slate-950 border-amber-500'
                                                            : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-100'
                                                    }`}
                                                >
                                                    🕒 Horário
                                                </button>
                                                {newAbsence.periodMode === 'time' && (
                                                    <input
                                                        type="text"
                                                        className="flex-1 p-2 border border-amber-400 rounded-lg bg-white text-xs font-bold outline-none focus:ring-2 focus:ring-amber-300"
                                                        placeholder="Ex: 07:30 às 10:02 ou 07:20"
                                                        value={newAbsence.timeRange}
                                                        onChange={e => setNewAbsence({ ...newAbsence, timeRange: e.target.value })}
                                                    />
                                                )}
                                            </div>
                                        </div>
                                        <div className="md:col-span-2">
                                            <label className="text-xs font-bold text-slate-500">Motivo / Observação</label>
                                            <input type="text" className="w-full p-2 border rounded bg-white" placeholder="Ex: Dor de barriga, Atestado Dr. Fulano..." value={newAbsence.reason} onChange={e => setNewAbsence({ ...newAbsence, reason: e.target.value })} />
                                        </div>
                                        <div className="md:col-span-4">
                                            <label className="text-xs font-bold text-slate-500">Anexo (Atestado/Foto)</label>
                                            <input
                                                ref={absenceFileInputRef}
                                                type="file"
                                                accept="image/*"
                                                capture="environment"
                                                className="hidden"
                                                onChange={(e) => setAbsenceFile(e.target.files ? e.target.files[0] : null)}
                                            />
                                            <button
                                                onClick={() => absenceFileInputRef.current?.click()}
                                                className="w-full py-2 px-4 border border-dashed border-blue-300 rounded-lg text-blue-600 bg-blue-50 hover:bg-blue-100 text-xs font-bold flex items-center justify-center gap-2"
                                            >
                                                <DocumentTextIcon className="h-4 w-4" />
                                                {absenceFile ? 'Arquivo Selecionado' : 'Anexar Foto/Atestado'}
                                            </button>
                                        </div>
                                    </div>
                                )}
                                <div className="overflow-x-auto">
                                    <table className="w-full text-sm text-left">
                                        <thead className="bg-slate-100 text-slate-600 font-bold">
                                            <tr>
                                                <th className="p-3">Tipo</th>
                                                <th className="p-3">Período</th>
                                                <th className="p-3">Motivo</th>
                                                <th className="p-3 text-center">Ações</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {[...absences]
                                                .sort((a, b) => String(a.startDate || '').localeCompare(String(b.startDate || '')))
                                                .map(abs => {
                                                const parsed = parseAbsenceReason(abs.reason);
                                                const absBadgeCls =
                                                    abs.type === 'Falta Injustificada' ? 'bg-red-50 text-red-700 border-red-200' :
                                                    abs.type === 'Atestado Médico' ? 'bg-blue-50 text-blue-700 border-blue-200' :
                                                    abs.type === 'Declaração' ? 'bg-cyan-50 text-cyan-700 border-cyan-200' :
                                                    abs.type === 'Licença' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                                                    abs.type === 'Suspensão' ? 'bg-amber-50 text-amber-800 border-amber-200' :
                                                    'bg-purple-50 text-purple-700 border-purple-200';
                                                return (
                                                <tr key={abs.id} className="border-b hover:bg-slate-50">
                                                    <td className="p-3">
                                                        <span className={`px-2.5 py-1 rounded-md text-xs font-bold border ${absBadgeCls}`}>
                                                            {abs.type}
                                                        </span>
                                                    </td>
                                                    <td className="p-3 text-slate-600 font-medium">
                                                        <div>
                                                            {formatDbDate(abs.startDate)}
                                                            {abs.endDate && abs.endDate !== abs.startDate ? ` até ${formatDbDate(abs.endDate)}` : ''}
                                                        </div>
                                                        {parsed.periodMode && (
                                                            <span
                                                                className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-black ${
                                                                    parsed.periodMode === 'full_day'
                                                                        ? 'bg-slate-100 text-slate-700'
                                                                        : 'bg-amber-100 text-amber-900'
                                                                }`}
                                                            >
                                                                {parsed.periodMode === 'full_day' ? '☀️ Dia todo' : `🕒 ${parsed.timeLabel}`}
                                                            </span>
                                                        )}
                                                    </td>
                                                    <td className="p-3 text-slate-600 whitespace-normal break-words">
                                                        {parsed.cleanReason || '-'}
                                                        {abs.attachmentUrl && (
                                                            <a href={abs.attachmentUrl} target="_blank" rel="noopener noreferrer" className="ml-2 inline-flex items-center gap-1 text-blue-500 hover:underline text-xs">
                                                                <DownloadIcon className="h-3 w-3" /> Ver Anexo
                                                            </a>
                                                        )}
                                                    </td>
                                                    <td className="p-3 text-center">
                                                        {!readOnly && (
                                                            <div className="inline-flex items-center gap-2.5">
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleStartEditAbsence(abs)}
                                                                    className="text-blue-500 hover:text-blue-700 cursor-pointer"
                                                                    title="Editar Ausência"
                                                                >
                                                                    <PencilIcon className="h-4 w-4" />
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleDeleteAbsence(abs.id)}
                                                                    className="text-red-400 hover:text-red-600 cursor-pointer"
                                                                    title="Excluir Ausência"
                                                                >
                                                                    <TrashIcon className="h-4 w-4" />
                                                                </button>
                                                            </div>
                                                        )}
                                                    </td>
                                                </tr>
                                                );
                                            })}
                                            {absences.length === 0 && <tr><td colSpan={4} className="p-4 text-center text-slate-400">Nenhum registro encontrado.</td></tr>}
                                        </tbody>
                                    </table>
                                </div>
                            </div>

                            {/* Férias */}
                            {(() => {
                                const periodStatsMap: Record<string, { gozados: number; agendados: number; vendidos: number }> = {};
                                const nowDate = new Date();

                                if (employee.admissionDate) {
                                    const admParts = employee.admissionDate.split('T')[0].split('-');
                                    if (admParts.length === 3) {
                                        const admDate = new Date(parseInt(admParts[0], 10), parseInt(admParts[1], 10) - 1, parseInt(admParts[2], 10));
                                        const today = new Date();
                                        today.setHours(0, 0, 0, 0);
                                        if (today.getTime() >= admDate.getTime()) {
                                            // Gera todos os períodos aquisitivos desde a admissão até o período em curso
                                            let y = admDate.getFullYear();
                                            while (new Date(y, admDate.getMonth(), admDate.getDate()).getTime() <= today.getTime()) {
                                                const yStr = String(y);
                                                if (!periodStatsMap[yStr]) {
                                                    periodStatsMap[yStr] = { gozados: 0, agendados: 0, vendidos: 0 };
                                                }
                                                y++;
                                            }
                                        }
                                    }
                                }

                                vacations.forEach(vac => {
                                    const p = (vac.period || 'Sem Período').trim();
                                    if (!periodStatsMap[p]) periodStatsMap[p] = { gozados: 0, agendados: 0, vendidos: 0 };
                                    const days = getDurationDays(vac.startDate, vac.endDate);
                                    if (!isNaN(days) && vac.status !== 'Cancelada') {
                                        if (vac.status === 'Gozada') {
                                            periodStatsMap[p].gozados += days;
                                        } else if (vac.status === 'Vendida') {
                                            periodStatsMap[p].vendidos += days;
                                        } else {
                                            periodStatsMap[p].agendados += days;
                                        }
                                    }
                                });

                                const periodEntries = Object.entries(periodStatsMap)
                                    .sort((a, b) => a[0].localeCompare(b[0]))
                                    .map(([period, stats]) => {
                                        const clt = getCltPeriodInfo(employee.admissionDate, period);
                                        const totalUsed = stats.gozados + stats.agendados + stats.vendidos;
                                        const balance = Math.max(0, 30 - totalUsed);
                                        const deadline = clt.concessiveDeadline;
                                        let daysToDeadline: number | null = null;
                                        let alertStatus: 'overdue' | 'warning' | 'ok' | 'acquiring' | 'settled' = 'settled';
                                        if (!clt.isAcquired && totalUsed === 0) {
                                            alertStatus = 'acquiring';
                                        } else if (balance > 0) {
                                            if (deadline && clt.isAcquired) {
                                                daysToDeadline = Math.ceil((deadline.getTime() - nowDate.getTime()) / (1000 * 60 * 60 * 24));
                                                if (daysToDeadline < 0) alertStatus = 'overdue';
                                                else if (daysToDeadline <= 120) alertStatus = 'warning';
                                                else alertStatus = 'ok';
                                            } else {
                                                alertStatus = clt.isAcquired ? 'ok' : 'acquiring';
                                            }
                                        }
                                        return { period, clt, stats, totalUsed, balance, deadline, daysToDeadline, alertStatus };
                                    });

                                const pendingReminders = periodEntries.filter(e => e.balance > 0 && e.clt.isAcquired);
                                const overdueCount = pendingReminders.filter(e => e.alertStatus === 'overdue').length;
                                const warningCount = pendingReminders.filter(e => e.alertStatus === 'warning').length;

                                return (
                            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-100">
                                <div className="flex flex-wrap items-center justify-between gap-2 mb-4 border-b pb-2">
                                    <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                                        <ClockIcon className="h-5 w-5 text-blue-500" />
                                        Controle de Férias (Base CLT: 30 dias)
                                    </h3>
                                    {employee.admissionDate && (
                                        <span className="text-xs font-semibold text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
                                            Admissão: <strong className="text-slate-700">{formatDbDate(employee.admissionDate)}</strong>
                                        </span>
                                    )}
                                </div>

                                {/* Lembretes de Férias Vencidas / A Vencer / Saldo em Haver */}
                                {pendingReminders.length > 0 && (
                                    <div className={`mb-4 p-3.5 rounded-xl border ${
                                        overdueCount > 0
                                            ? 'bg-red-50 border-red-200 text-red-900'
                                            : warningCount > 0
                                                ? 'bg-amber-50 border-amber-200 text-amber-900'
                                                : 'bg-blue-50/70 border-blue-200 text-blue-900'
                                    }`}>
                                        <div className="font-extrabold text-xs uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                                            <span>{overdueCount > 0 ? '🚨' : warningCount > 0 ? '⏰' : '📌'}</span>
                                            <span>
                                                {overdueCount > 0
                                                    ? 'Lembrete: Férias Vencidas / Saldo Pendente'
                                                    : warningCount > 0
                                                        ? 'Lembrete: Férias Próximas do Vencimento'
                                                        : 'Lembrete: Saldo de Férias em Haver'}
                                            </span>
                                        </div>
                                        <div className="space-y-1 text-xs">
                                            {pendingReminders.map(rem => (
                                                <div key={rem.period} className="flex flex-wrap items-center justify-between gap-2 bg-white/75 px-3 py-1.5 rounded-lg border border-black/5">
                                                    <div>
                                                        <strong>Período {rem.clt.label}</strong>: restam{' '}
                                                        <strong className="text-blue-800">{rem.balance} {rem.balance === 1 ? 'dia' : 'dias'} em haver</strong>
                                                        {rem.stats.gozados > 0 && <span className="text-slate-500"> (já tirou {rem.stats.gozados}d)</span>}
                                                        {rem.stats.vendidos > 0 && <span className="text-amber-700"> (vendeu {rem.stats.vendidos}d)</span>}
                                                    </div>
                                                    <div className="font-bold text-[11px]">
                                                        {rem.deadline ? (
                                                            rem.alertStatus === 'overdue' ? (
                                                                <span className="text-red-700">⚠️ VENCEU em {rem.deadline.toLocaleDateString('pt-BR')} (há {Math.abs(rem.daysToDeadline || 0)} dias)</span>
                                                            ) : (
                                                                <span className={rem.alertStatus === 'warning' ? 'text-amber-700' : 'text-slate-600'}>
                                                                    Prazo limite: {rem.deadline.toLocaleDateString('pt-BR')} ({rem.daysToDeadline} dias)
                                                                </span>
                                                            )
                                                        ) : (
                                                            <span className="text-slate-500">Cadastre a Data de Admissão para calcular vencimento</span>
                                                        )}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {!readOnly && (
                                    <div ref={vacationFormRef} className={`mb-4 border p-4 rounded-xl space-y-3 ${editingVacationId ? 'bg-emerald-50/70 border-emerald-300' : 'bg-blue-50/50 border-blue-100'}`}>
                                        {editingVacationId && (
                                            <div className="flex items-center justify-between text-xs font-black text-emerald-900">
                                                <span>✏️ Editando registro de férias</span>
                                                <button
                                                    type="button"
                                                    onClick={handleCancelEditVacation}
                                                    className="text-slate-600 hover:text-slate-900 underline cursor-pointer"
                                                >
                                                    Cancelar edição
                                                </button>
                                            </div>
                                        )}
                                        {vacationTargetDays !== null && !editingVacationId && (
                                            <div className="flex items-center justify-between bg-blue-100/80 border border-blue-200 text-blue-900 px-3 py-2 rounded-lg text-xs font-bold">
                                                <span>
                                                    📅 Agendando saldo restante de <strong>{vacationTargetDays} dias</strong> do Período <strong>{newVacation.period}</strong> — informe a Data Início que a Data Fim será calculada automaticamente!
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => setVacationTargetDays(null)}
                                                    className="text-blue-700 hover:underline ml-2"
                                                >
                                                    Limpar
                                                </button>
                                            </div>
                                        )}
                                        <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
                                            <div>
                                                <label className="text-xs font-bold text-slate-500 uppercase">Período Aquisitivo (CLT)</label>
                                                <select className="w-full mt-1 p-2 border rounded-lg bg-white text-xs font-bold" value={newVacation.period} onChange={e => setNewVacation({ ...newVacation, period: e.target.value })}>
                                                    <option value="">Selecione</option>
                                                    {Array.from(new Set([...periodsOptions, ...(newVacation.period ? [newVacation.period] : [])])).map(p => {
                                                        const info = getCltPeriodInfo(employee.admissionDate, p);
                                                        return (
                                                            <option key={p} value={p}>
                                                                {info.acqStart
                                                                    ? `${info.label} (${info.isAcquired ? '30d' : `Em aquisição ${info.monthsWorked}/12m`})`
                                                                    : p}
                                                            </option>
                                                        );
                                                    })}
                                                </select>
                                            </div>
                                            <div>
                                                <MobileFriendlyDateInput
                                                    label="Início do Gozo"
                                                    value={newVacation.startDate}
                                                    onChange={v => {
                                                        if (vacationTargetDays && !editingVacationId && v && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
                                                            const [y, m, d] = v.split('-').map(Number);
                                                            const endDt = new Date(y, m - 1, d + vacationTargetDays - 1);
                                                            const endStr = `${endDt.getFullYear()}-${String(endDt.getMonth() + 1).padStart(2, '0')}-${String(endDt.getDate()).padStart(2, '0')}`;
                                                            setNewVacation({ ...newVacation, startDate: v, endDate: endStr });
                                                        } else {
                                                            setNewVacation({ ...newVacation, startDate: v });
                                                        }
                                                    }}
                                                    disabled={readOnly}
                                                />
                                            </div>
                                            <div>
                                                <MobileFriendlyDateInput label="Fim do Gozo" value={newVacation.endDate} onChange={v => setNewVacation({ ...newVacation, endDate: v })} disabled={readOnly} />
                                                {newVacation.startDate && newVacation.endDate && (() => {
                                                    const previewDays = getDurationDays(newVacation.startDate, newVacation.endDate);
                                                    return (
                                                        <div className={`text-[10px] font-black mt-1 ${previewDays > 0 ? 'text-[#0F3F5C]' : 'text-rose-600'}`}>
                                                            {previewDays > 0 ? `📅 Duração: ${previewDays} ${previewDays === 1 ? 'dia' : 'dias'}` : '⚠️ Data Fim menor que Data Início'}
                                                        </div>
                                                    );
                                                })()}
                                            </div>
                                            <div>
                                                <label className="text-xs font-bold text-slate-500 uppercase">Status</label>
                                                <select className="w-full mt-1 p-2 border rounded-lg bg-white" value={newVacation.status || 'Agendada'} onChange={e => setNewVacation({ ...newVacation, status: e.target.value })}>
                                                    <option value="Agendada">Agendada</option>
                                                    <option value="Programada">Programada</option>
                                                    <option value="Gozada">Gozada (Tirada)</option>
                                                    <option value="Vendida">Vendida (Abono / Receber)</option>
                                                    <option value="Cancelada">Cancelada</option>
                                                </select>
                                            </div>
                                            <div className="flex flex-col justify-end">
                                                <button
                                                    type="button"
                                                    onClick={handleAddVacation}
                                                    className={`text-white font-bold py-2.5 px-4 rounded-lg transition cursor-pointer ${editingVacationId ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-blue-600 hover:bg-blue-700'}`}
                                                >
                                                    {editingVacationId ? 'Salvar Alteração' : 'Registrar Férias'}
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                )}
                                <div className="overflow-x-auto">
                                    <table className="w-full text-sm text-left">
                                        <thead className="bg-slate-100 text-slate-600 font-bold">
                                            <tr>
                                                <th className="p-3">Período Aquisitivo</th>
                                                <th className="p-3">Data de Gozo</th>
                                                <th className="p-3">Duração</th>
                                                <th className="p-3">Status</th>
                                                <th className="p-3 text-center">Ações</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {[...vacations]
                                                .sort((a, b) => String(a.startDate || '').localeCompare(String(b.startDate || '')))
                                                .map(vac => {
                                                const durationDays = getDurationDays(vac.startDate, vac.endDate);
                                                return (
                                                    <tr key={vac.id} className={`border-b hover:bg-slate-50 ${editingVacationId === vac.id ? 'bg-emerald-50/50' : ''}`}>
                                                        <td className="p-3 font-semibold text-slate-700">
                                                            {vac.period ? getCltPeriodInfo(employee.admissionDate, vac.period).label : '-'}
                                                        </td>
                                                        <td className="p-3 text-slate-600">
                                                            {vac.status === 'Vendida'
                                                                ? <span className="text-amber-700 font-semibold">💰 Abono / Recebido ({formatDbDate(vac.startDate)})</span>
                                                                : `${formatDbDate(vac.startDate)} a ${formatDbDate(vac.endDate)}`}
                                                        </td>
                                                        <td className="p-3 text-slate-600 font-medium">
                                                            {isNaN(durationDays) || durationDays <= 0 ? '-' : `${durationDays} ${durationDays === 1 ? 'dia' : 'dias'}`}
                                                        </td>
                                                        <td className="p-3">
                                                            {readOnly ? (
                                                                <span className={`px-2 py-1 rounded text-xs font-bold border ${
                                                                    vac.status === 'Gozada'
                                                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                                        : vac.status === 'Vendida'
                                                                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                                                                            : vac.status === 'Cancelada'
                                                                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                                                : 'bg-blue-50 text-blue-700 border-blue-200'
                                                                }`}>
                                                                    {vac.status === 'Gozada' ? 'Gozada (Tirada)' : vac.status === 'Vendida' ? 'Vendida (Abono / Receber)' : vac.status}
                                                                </span>
                                                            ) : (
                                                                <select
                                                                    value={vac.status || 'Agendada'}
                                                                    onChange={e => handleUpdateVacationStatus(vac.id, e.target.value)}
                                                                    className={`px-2 py-1 rounded text-xs font-bold border cursor-pointer outline-none ${
                                                                        vac.status === 'Gozada'
                                                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                                            : vac.status === 'Vendida'
                                                                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                                                                : vac.status === 'Cancelada'
                                                                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                                                    : 'bg-blue-50 text-blue-700 border-blue-200'
                                                                    }`}
                                                                >
                                                                    <option value="Agendada">Agendada</option>
                                                                    <option value="Programada">Programada</option>
                                                                    <option value="Gozada">Gozada (Tirada)</option>
                                                                    <option value="Vendida">Vendida (Abono / Receber)</option>
                                                                    <option value="Cancelada">Cancelada</option>
                                                                </select>
                                                            )}
                                                        </td>
                                                        <td className="p-3 text-center">
                                                            {!readOnly && (
                                                                <div className="inline-flex items-center gap-2.5">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleStartEditVacation(vac)}
                                                                        className="text-blue-500 hover:text-blue-700 cursor-pointer"
                                                                        title="Editar Férias"
                                                                    >
                                                                        <PencilIcon className="h-4 w-4" />
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => handleDeleteVacation(vac.id)}
                                                                        className="text-red-400 hover:text-red-600 cursor-pointer"
                                                                        title="Excluir Férias"
                                                                    >
                                                                        <TrashIcon className="h-4 w-4" />
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                            {vacations.length === 0 && <tr><td colSpan={5} className="p-4 text-center text-slate-400">Nenhuma férias registrada.</td></tr>}
                                        </tbody>
                                    </table>
                                </div>

                                {/* Resumo de Saldos por Período (exibe todos os períodos aquisitivos adquiridos + lançados) */}
                                {periodEntries.length > 0 && (
                                    <div className="mt-6 bg-slate-50 p-4 rounded-xl border border-slate-200">
                                        <h4 className="font-bold text-slate-700 text-sm mb-3 uppercase tracking-wider">Saldo por Período Aquisitivo (Base: 30 dias)</h4>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                            {periodEntries.map(({ period, clt, stats, balance, deadline, daysToDeadline, alertStatus }) => (
                                                <div key={period} className={`bg-white p-4 rounded-xl border shadow-sm flex flex-col justify-between ${
                                                    alertStatus === 'overdue' ? 'border-red-300 ring-1 ring-red-200' :
                                                    alertStatus === 'warning' ? 'border-amber-300 ring-1 ring-amber-200' :
                                                    alertStatus === 'acquiring' ? 'border-sky-200 bg-sky-50/30' :
                                                    'border-slate-200'
                                                }`}>
                                                    <div>
                                                        <div className="flex justify-between items-start gap-2 mb-1.5">
                                                            <div>
                                                                <span className="font-extrabold text-slate-800 block text-sm">
                                                                    {clt.label}
                                                                </span>
                                                                <span className="text-[10px] font-bold text-slate-400 uppercase">
                                                                    {clt.isAcquired ? 'Período Aquisitivo Completo (30 dias CLT)' : `Em aquisição • ${clt.monthsWorked}/12 meses (~${clt.proportionalDays}d proporcionais)`}
                                                                </span>
                                                            </div>
                                                            <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold shrink-0 ${
                                                                !clt.isAcquired && balance === 30
                                                                    ? 'bg-sky-100 text-sky-800'
                                                                    : balance <= 0
                                                                        ? 'bg-emerald-100 text-emerald-700'
                                                                        : balance === 30
                                                                            ? 'bg-slate-100 text-slate-700'
                                                                            : 'bg-blue-100 text-blue-700'
                                                            }`}>
                                                                {!clt.isAcquired && balance === 30
                                                                    ? '⏳ Em aquisição'
                                                                    : balance <= 0
                                                                        ? '✓ Quitado (30d)'
                                                                        : `${balance} ${balance === 1 ? 'dia' : 'dias'} em haver`}
                                                            </span>
                                                        </div>

                                                        {deadline && balance > 0 && clt.isAcquired && (
                                                            <div className="mb-2.5">
                                                                <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-extrabold ${
                                                                    alertStatus === 'overdue'
                                                                        ? 'bg-red-100 text-red-700 animate-pulse'
                                                                        : alertStatus === 'warning'
                                                                            ? 'bg-amber-100 text-amber-800'
                                                                            : 'bg-slate-100 text-slate-600'
                                                                }`}>
                                                                    {alertStatus === 'overdue'
                                                                        ? `⚠️ VENCIDAS desde ${deadline.toLocaleDateString('pt-BR')} (${Math.abs(daysToDeadline || 0)}d atraso)`
                                                                        : `Prazo concessivo CLT: até ${deadline.toLocaleDateString('pt-BR')} (faltam ${daysToDeadline} dias)`}
                                                                </span>
                                                            </div>
                                                        )}

                                                        {!clt.isAcquired && clt.acqEnd && (
                                                            <div className="mb-2.5">
                                                                <span className="inline-block px-2 py-0.5 rounded text-[10px] font-extrabold bg-sky-100 text-sky-800">
                                                                    📆 Completa 30 dias em {clt.acqEnd.toLocaleDateString('pt-BR')}
                                                                </span>
                                                            </div>
                                                        )}

                                                        <div className="text-xs text-slate-500 space-y-1">
                                                            <div className="flex justify-between"><span>Gozados (Tirados):</span> <span className="font-semibold text-emerald-700">{stats.gozados} dias</span></div>
                                                            <div className="flex justify-between"><span>Agendados / Programados:</span> <span className="font-semibold text-blue-700">{stats.agendados} dias</span></div>
                                                            <div className="flex justify-between"><span>Vendidos / Recebidos (Abono):</span> <span className="font-semibold text-amber-700">{stats.vendidos} dias</span></div>
                                                            <div className="flex justify-between pt-1 border-t border-slate-100">
                                                                <span className="font-bold text-slate-700">Saldo Restante (Em Haver):</span>
                                                                <span className={`font-black ${balance > 0 ? 'text-blue-700' : 'text-emerald-600'}`}>{balance} dias</span>
                                                            </div>
                                                            <div className="w-full bg-slate-100 h-2 rounded-full mt-2 overflow-hidden flex">
                                                                <div className="bg-emerald-500 h-full" style={{ width: `${Math.min(100, (stats.gozados / 30) * 100)}%` }} title={`Gozados: ${stats.gozados} dias`}></div>
                                                                <div className="bg-blue-500 h-full" style={{ width: `${Math.min(100, (stats.agendados / 30) * 100)}%` }} title={`Agendados: ${stats.agendados} dias`}></div>
                                                                <div className="bg-amber-500 h-full" style={{ width: `${Math.min(100, (stats.vendidos / 30) * 100)}%` }} title={`Vendidos/Recebidos: ${stats.vendidos} dias`}></div>
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* Atalhos Rápidos de Ação */}
                                                    {balance > 0 && !readOnly && (
                                                        <div className="mt-4 pt-3 border-t border-dashed border-slate-200 grid grid-cols-3 gap-1.5">
                                                            <button
                                                                type="button"
                                                                onClick={() => handlePrefillScheduleRemaining(period, balance)}
                                                                className="bg-blue-50 hover:bg-blue-100 text-blue-700 text-[10px] font-bold py-1.5 px-2 rounded-lg border border-blue-200 transition text-center cursor-pointer"
                                                            >
                                                                📅 Agendar ({balance}d)
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleQuickSellVacation(period, balance)}
                                                                className="bg-amber-50 hover:bg-amber-100 text-amber-800 text-[10px] font-bold py-1.5 px-2 rounded-lg border border-amber-200 transition text-center cursor-pointer"
                                                            >
                                                                💰 Vender / Receber
                                                            </button>
                                                            <button
                                                                type="button"
                                                                onClick={() => handleQuickSettleVacation(period, balance)}
                                                                className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-[10px] font-bold py-1.5 px-2 rounded-lg border border-emerald-200 transition text-center cursor-pointer"
                                                            >
                                                                ✓ Quitar ({balance}d)
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                                );
                            })()}
                        </div>
                    )}

                    {activeTab === 'tasks' && (
                        <div className="space-y-6">
                            <h3 className="text-lg font-bold text-slate-800">Pendências e Kaizens Atribuídos</h3>
                            {kaizenTasks.length === 0 ? (
                                <p className="text-slate-500">Nenhuma pendência encontrada para este funcionário.</p>
                            ) : (
                                <div className="grid grid-cols-1 gap-4">
                                    {kaizenTasks.map(task => (
                                        <div key={task.id} className="bg-white p-4 rounded-xl shadow-sm border border-l-4 border-l-orange-500 border-slate-100 flex gap-4">
                                            <div className="flex-1">
                                                <div className="flex justify-between items-start mb-2">
                                                    <h4 className="font-bold text-slate-800">{task.description}</h4>
                                                    <span className={`px-2 py-1 rounded-full text-xs font-bold ${task.status === 'Aberto' ? 'bg-red-100 text-red-600' : 'bg-orange-100 text-orange-600'}`}>{task.status}</span>
                                                </div>
                                                <p className="text-sm text-slate-500 mb-2">Setor: {task.sector} | Aberto em: {new Date(task.date).toLocaleDateString('pt-BR')}</p>
                                                <div className="bg-yellow-50 p-3 rounded-lg text-sm text-yellow-800 border border-yellow-200">
                                                    <strong>Ação Necessária:</strong> Este problema foi atribuído a você. Por favor, acesse o módulo de Melhoria Contínua para registrar as ações tomadas ou resolver o problema.
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </div >
    );
};

// --- STATIC ORG CHART (Fixed Structure) ---
// The hierarchy is hardcoded. Only employees in slots and shift times are editable.

const VLine: React.FC<{ height?: number }> = ({ height = 32 }) => (
    <div className="org-vline" style={{ width: 2, height: height || 32, background: '#000', margin: '0 auto' }} />
);

const BlueLabelBox: React.FC<{ label: string }> = ({ label }) => {
    const [currentText, setCurrentText] = React.useState(label);
    const [isEditing, setIsEditing] = React.useState(false);
    
    React.useEffect(() => {
        const stored = localStorage.getItem('gestao_label_' + label);
        if (stored) setCurrentText(stored);
    }, [label]);

    const handleSave = (newVal: string) => {
        const finalVal = newVal.trim() || label;
        setCurrentText(finalVal);
        localStorage.setItem('gestao_label_' + label, finalVal);
        setIsEditing(false);
    };

    return (
        <div 
            onClick={() => setIsEditing(true)}
            style={{ 
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: '#4F81BD', 
                border: '2.5px solid #2F5496', 
                borderRadius: '6px',
                color: '#ffffff',
                fontWeight: 900, 
                fontSize: '13px', 
                textTransform: 'uppercase',
                padding: '10px 28px', 
                textAlign: 'center', 
                minWidth: '180px', 
                boxSizing: 'border-box',
                cursor: 'pointer',
                lineHeight: '1.2',
                boxShadow: '0 2px 4px rgba(0,0,0,0.12)'
            }}
            title="Clique para editar este título"
        >
            {isEditing ? (
                <input 
                    autoFocus
                    value={currentText}
                    onChange={e => setCurrentText(e.target.value)}
                    onBlur={e => handleSave(e.target.value)}
                    onKeyDown={e => {
                        if (e.key === 'Enter') handleSave((e.target as HTMLInputElement).value);
                        if (e.key === 'Escape') setIsEditing(false);
                    }}
                    style={{
                        background: 'transparent',
                        border: 'none',
                        color: '#ffffff',
                        fontWeight: 900,
                        fontSize: '13px',
                        textTransform: 'uppercase',
                        textAlign: 'center',
                        width: '100%',
                        outline: 'none',
                        padding: 0,
                        margin: 0
                    }}
                />
            ) : (
                <span style={{ 
                    whiteSpace: 'nowrap', 
                    display: 'block', 
                    color: '#ffffff',
                    fontWeight: 900,
                    fontSize: '13px',
                    letterSpacing: '0.5px',
                    textTransform: 'uppercase'
                }}>
                    {(currentText || label).toUpperCase()}
                </span>
            )}
        </div>
    );
};

interface SlotDef { key: string; title: string; }
interface ShiftCardProps {
    shiftKey: string; defaultTime: string; slots: SlotDef[];
    employees: Employee[]; shiftTimes: Record<string, string>;
    onEditShiftTime: (key: string, cur: string) => void;
    onAddEmployee: (slotKey: string) => void;
    onUnassign: (slotKey: string) => void;
    onAddSlot?: (shiftKey: string) => void;
    onDeleteShift?: (shiftKey: string) => void;
    onDeleteSlot?: (shiftKey: string, slotKey: string) => void;
}
const StaticShiftCard: React.FC<ShiftCardProps> = ({
    shiftKey, defaultTime, slots, employees, shiftTimes, onEditShiftTime, onAddEmployee, onUnassign, onAddSlot, onDeleteShift, onDeleteSlot
}) => {
    const display = shiftTimes[shiftKey] || defaultTime;
    return (
        <div style={{ border: '1.5px solid #9ca3af', background: '#fff', minWidth: 220, maxWidth: 280 }}>
            <div
                style={{
                    background: '#f1f5f9', borderBottom: '1px solid #d1d5db', padding: '7px 12px',
                    textAlign: 'center', fontWeight: 900, fontSize: 13, textTransform: 'uppercase',
                    color: '#1e293b', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
                }}
            >
                <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, cursor: 'pointer' }} onClick={() => onEditShiftTime(shiftKey, display)} title="Clique para editar horário">
                    {display}
                    <PencilIcon className="no-print h-3.5 w-3.5 opacity-50" />
                </div>
                {onDeleteShift && (
                    <button onClick={(e) => { e.stopPropagation(); onDeleteShift(shiftKey); }} className="no-print" style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: '#ef4444', padding: 0 }} title="Excluir Turno">
                        <TrashIcon className="h-4 w-4" />
                    </button>
                )}
            </div>
            <div style={{ padding: '10px 14px' }}>
                {slots.map(slot => {
                    const occ = employees.find(e => e.orgPositionId === slot.key);
                    return (
                        <div key={slot.key} style={{ marginBottom: 5, display: 'flex', alignItems: 'center', gap: 5 }}>
                            {occ ? (
                                <>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                        <div style={{ height: 28, width: 28, borderRadius: '50%', background: '#e2e8f0', overflow: 'hidden', border: '1px solid #cbd5e1', flexShrink: 0 }}>
                                            {occ.photoUrl ? (
                                                <img src={occ.photoUrl} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                            ) : (
                                                <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, color: '#64748b' }}>
                                                    {occ.name.charAt(0)}
                                                </div>
                                            )}
                                        </div>
                                        <div style={{ display: 'flex', flexDirection: 'column' }}>
                                            <span 
                                                style={{ fontWeight: 800, fontSize: 12, color: '#0f172a', cursor: 'pointer', textTransform: 'uppercase', lineHeight: 1 }}
                                                title="Clique para desvincular"
                                                onClick={() => onUnassign(slot.key)}
                                            >{occ.name.toUpperCase()}</span>
                                            <span style={{ fontSize: 10, color: '#64748b', marginTop: 2 }}>{slot.title}</span>
                                        </div>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <span style={{ fontSize: 12, color: '#94a3b8', fontStyle: 'italic' }}>???? ( {slot.title} )</span>
                                    <button
                                        onClick={() => onAddEmployee(slot.key)}
                                        className="no-print"
                                        style={{ background: '#dbeafe', border: 'none', borderRadius: 4, padding: '2px 7px', fontSize: 13, color: '#2563eb', cursor: 'pointer', fontWeight: 700, marginLeft: 4 }}
                                    >+</button>
                                    {onDeleteSlot && (
                                        <button
                                            onClick={() => onDeleteSlot(shiftKey, slot.key)}
                                            className="no-print"
                                            style={{ background: '#fee2e2', border: 'none', borderRadius: 4, padding: '2px 7px', fontSize: 13, color: '#ef4444', cursor: 'pointer', fontWeight: 700, marginLeft: 4 }}
                                            title="Excluir Vaga"
                                        >x</button>
                                    )}
                                </>
                            )}
                        </div>
                    );
                })}
                {onAddSlot && (
                    <div style={{ marginTop: 8, textAlign: 'center' }}>
                        <button
                            onClick={() => onAddSlot(shiftKey)}
                            className="no-print"
                            style={{ fontSize: 11, fontWeight: 'bold', color: '#0ea5e9', cursor: 'pointer', background: '#f0f9ff', border: '1px dashed #0ea5e9', borderRadius: 4, padding: '4px 8px', width: '100%' }}
                        >
                            + Adicionar Vaga
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
};

// Static shift definitions fallback
const DEFAULT_SHIFTS = {
    adm1:       { key: 'adm_t1',     def: 'TURNO 2:00 AS 11:34', slots: [{ key: 'adm_t1_enc', title: 'encarregado' }] },
    adm2:       { key: 'adm_t2',     def: 'TURNO 5:00 AS 14:44', slots: [{ key: 'adm_t2_ges', title: 'gestor qualidade' }] },
    tr1_t1:     { key: 'tr1_t1',     def: 'TURNO 7:45 AS 17:30', slots: [{ key: 'tr1_t1_op', title: 'operador' }, { key: 'tr1_t1_a1', title: 'Auxiliar' }, { key: 'tr1_t1_a2', title: 'Auxiliar' }] },
    tc1_t1:     { key: 'tc1_t1',     def: 'TURNO 5:00 AS 14:44', slots: [{ key: 'tc1_t1_op', title: 'operador' }, { key: 'tc1_t1_a1', title: 'Auxiliar' }] },
    tc1_t2:     { key: 'tc1_t2',     def: 'TURNO 2:00 AS 11:34', slots: [{ key: 'tc1_t2_op', title: 'operador' }, { key: 'tc1_t2_a1', title: 'Auxiliar' }] },
    tc2_t1:     { key: 'tc2_t1',     def: 'TURNO 5:00 AS 14:44', slots: [{ key: 'tc2_t1_op', title: 'operador' }, { key: 'tc2_t1_a1', title: 'Auxiliar' }] },
    malha_t1:   { key: 'malha_t1',   def: 'TURNO 7:45 AS 17:30', slots: [{ key: 'malha_t1_op', title: 'operador' }, { key: 'malha_t1_a1', title: 'Auxiliar' }, { key: 'malha_t1_a2', title: 'Auxiliar' }] },
};

const OrgChart: React.FC<{
    employees: Employee[];
    units: OrgUnit[];
    positions: OrgPosition[];
    reloadData: () => void;
    triggerAddEmployee: (posId?: string, prefillSector?: string) => void;
    triggerEditEmployee: (emp: Employee) => void;
    evaluations: Evaluation[];
}> = ({ employees, units, positions, reloadData, triggerAddEmployee, triggerEditEmployee }) => {

    const [shiftTimes, setShiftTimes] = useState<Record<string, string>>(() => {
        try { const s = localStorage.getItem('orgShiftTimes'); return s ? JSON.parse(s) : {}; } catch { return {}; }
    });

    const [dynamicShifts, setDynamicShifts] = useState<Record<string, any>>(() => {
        try { const s = localStorage.getItem('orgDynamicShifts'); return s ? JSON.parse(s) : DEFAULT_SHIFTS; } catch { return DEFAULT_SHIFTS; }
    });

    const updateDynamicShifts = (newShifts: Record<string, any>) => {
        setDynamicShifts(newShifts);
        localStorage.setItem('orgDynamicShifts', JSON.stringify(newShifts));
    };

    const handleAddSlot = (shiftKey: string) => {
        const title = prompt('Digite o cargo/função para a nova vaga (ex: Auxiliar):');
        if (!title) return;
        const newShifts = { ...dynamicShifts };
        const dictKey = Object.keys(newShifts).find(k => newShifts[k].key === shiftKey);
        
        if (dictKey && newShifts[dictKey]) {
            const newSlotKey = `${shiftKey}_s${Date.now()}`;
            newShifts[dictKey] = {
                ...newShifts[dictKey],
                slots: [...(newShifts[dictKey].slots || []), { key: newSlotKey, title }]
            };
            updateDynamicShifts(newShifts);
        }
    };

    const handleDeleteShift = (shiftKey: string) => {
        if (!confirm('Tem certeza que deseja excluir este turno inteiro? Os colaboradores ficarão sem cargo no organograma.')) return;
        const newShifts = { ...dynamicShifts };
        const dictKey = Object.keys(newShifts).find(k => newShifts[k].key === shiftKey);
        if (dictKey) {
            delete newShifts[dictKey];
            updateDynamicShifts(newShifts);
        }
    };

    const handleDeleteSlot = (shiftKey: string, slotKey: string) => {
        if (!confirm('Tem certeza que deseja excluir esta vaga?')) return;
        const newShifts = { ...dynamicShifts };
        const dictKey = Object.keys(newShifts).find(k => newShifts[k].key === shiftKey);
        if (dictKey && newShifts[dictKey]) {
            newShifts[dictKey] = {
                ...newShifts[dictKey],
                slots: (newShifts[dictKey].slots || []).filter((s: any) => s.key !== slotKey)
            };
            updateDynamicShifts(newShifts);
        }
    };

    const handleAddShift = (prefix: string) => {
        const newKey = `${prefix}_${Date.now()}`;
        const newShifts = { ...dynamicShifts };
        newShifts[newKey] = {
            key: newKey,
            def: 'NOVO TURNO',
            slots: []
        };
        updateDynamicShifts(newShifts);
    };

    // Stats calculation
    const totalSlots = useMemo(() => {
        return Object.values(dynamicShifts).reduce((acc: number, s: any) => acc + (s.slots ? s.slots.length : 0), 0);
    }, [dynamicShifts]);

    const assignedCount = useMemo(() => {
        const slotKeys = Object.values(dynamicShifts).flatMap((s: any) => s.slots?.map((sl: any) => sl.key) || []);
        return employees.filter(e => e.orgPositionId && slotKeys.includes(e.orgPositionId)).length;
    }, [employees, dynamicShifts]);

    const vacanciesCount = totalSlots - assignedCount;

    const handlePrint = () => {
        window.print();
    };

    const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);
    const showToast = (message: string, type: 'success' | 'error' | 'info' = 'info') => {
        setToast({ message, type });
        setTimeout(() => setToast(null), 3000);
    };

    const copyToClipboard = async () => {
        try {
            const element = document.getElementById('org-chart-sheet');
            if (!element) return;

            showToast('Gerando imagem de alta resolução...', 'info');

            element.classList.add('is-capturing');
            // Wait a tiny bit for render updates
            await new Promise(resolve => setTimeout(resolve, 100));

            const canvas = await html2canvas(element, {
                scale: 2,
                useCORS: true,
                logging: false,
                backgroundColor: '#ffffff',
                scrollX: 0,
                scrollY: 0,
                onclone: (clonedDoc) => {
                    const clonedElement = clonedDoc.getElementById('org-chart-sheet');
                    if (clonedElement) {
                        clonedElement.style.overflow = 'visible';

                        // Substitui qualquer input remanescente por texto limpo no canvas
                        const clonedInputs = clonedElement.querySelectorAll('input');
                        clonedInputs.forEach((inp: any) => {
                            const val = inp.value || inp.getAttribute('value') || '';
                            const span = clonedDoc.createElement('span');
                            span.textContent = val.toUpperCase();
                            span.style.color = '#ffffff';
                            span.style.fontWeight = '900';
                            span.style.fontSize = '13px';
                            span.style.textTransform = 'uppercase';
                            span.style.letterSpacing = '0.5px';
                            span.style.whiteSpace = 'nowrap';
                            span.style.display = 'block';
                            span.style.textAlign = 'center';
                            span.style.lineHeight = '1.2';
                            inp.parentNode?.replaceChild(span, inp);
                        });
                    }
                }
            });

            element.classList.remove('is-capturing');

            canvas.toBlob(async (blob) => {
                if (blob) {
                    try {
                        await navigator.clipboard.write([
                            new ClipboardItem({ [blob.type]: blob })
                        ]);
                        showToast('Imagem copiada! Cole (Ctrl+V) no WhatsApp.', 'success');
                    } catch (err) {
                        // Fallback: Download file
                        const link = document.createElement('a');
                        link.download = `Organograma_Setorial_${new Date().toISOString().split('T')[0]}.png`;
                        link.href = canvas.toDataURL();
                        link.click();
                        showToast('Imagem baixada! Envie o arquivo no WhatsApp.', 'info');
                    }
                }
            }, 'image/png');
        } catch (e) {
            console.error(e);
            const element = document.getElementById('org-chart-sheet');
            if (element) element.classList.remove('is-capturing');
            showToast('Erro ao gerar imagem.', 'error');
        }
    };

    const handleEditShiftTime = (key: string, cur: string) => {
        const v = prompt('Editar horário (ex: TURNO 7:45 AS 17:30):', cur);
        if (v && v !== cur) {
            const next = { ...shiftTimes, [key]: v };
            setShiftTimes(next);
            localStorage.setItem('orgShiftTimes', JSON.stringify(next));
        }
    };

    // Added state for the NEW selection UI
    const [selectingFor, setSelectingFor] = useState<{ slotKey: string, title: string, sector: string } | null>(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [isUpdating, setIsUpdating] = useState(false);

    // Self-healing: Ensure hardcoded IDs exist in DB to satisfy Foreign Key constraints
    useEffect(() => {
        let isSyncing = false;
        const syncDB = async () => {
            if (isSyncing || units.length === 0) return;
            isSyncing = true;
            try {
                // Find or create a base unit for static positions
                let unitId = units[0]?.id;
                
                // Collect required IDs
                const requiredIds: string[] = [];
                Object.values(dynamicShifts).forEach((s: any) => s.slots.forEach((sl: any) => requiredIds.push(sl.key)));

                const missing = requiredIds.filter(id => !positions.find(p => p.id === id));
                if (missing.length > 0) {
                    console.log('Syncing missing positions:', missing);
                    for (const id of missing) {
                        try {
                            await insertItem<OrgPosition>('org_positions', {
                                id: id,
                                orgUnitId: unitId,
                                title: 'Slot'
                            });
                        } catch (e) {}
                    }
                    reloadData();
                }
            } catch (err) {} finally { isSyncing = false; }
        };
        syncDB();
    }, [positions.length, units.length, dynamicShifts]); // Only re-run if lengths or dynamic shifts change


    const handleUnassign = async (slotKey: string) => {
        if (!confirm('Desvincular este funcionário do cargo?')) return;
        const occ = employees.find(e => e.orgPositionId === slotKey);
        if (occ) await updateItem('employees', occ.id, { orgPositionId: null });
        reloadData();
    };

    const handleAddEmployee = (slotKey: string, title: string, sector: string) => {
        setSelectingFor({ slotKey, title, sector });
        setSearchTerm('');
    };

    const confirmAssignment = async (employeeId: string) => {
        if (!selectingFor || isUpdating) return;
        setIsUpdating(true);
        console.log('Confirming assignment for:', employeeId, selectingFor);
        
        try {
            const { slotKey, title, sector } = selectingFor;

            // 1. Desvincular quem estava antes no slot alvo (se houver)
            const occupants = employees.filter(e => e.orgPositionId === slotKey);
            for (const occ of occupants) {
                console.log('Clearing previous occupant:', occ.name);
                await updateItem('employees', occ.id, { orgPositionId: null });
            }

            // 2. Vincular o novo funcionário e sincronizar cargo/setor/máquina designada
            console.log('Updating employee:', employeeId, 'to', title, sector);

            // Determina a máquina atribuída padrão com base no setor do organograma
            let machineTarget: string | null = null;
            const secUpper = (sector || '').toUpperCase();
            if (secUpper.includes('TREFILA 1')) machineTarget = 'Trefila 1';
            else if (secUpper.includes('TREFILA 2')) machineTarget = 'Trefila 2';
            else if (secUpper.includes('TRELIÇA 1')) machineTarget = 'Treliça 1';
            else if (secUpper.includes('TRELIÇA 2')) machineTarget = 'Treliça 2';
            else if (secUpper.includes('MALHA')) machineTarget = 'Malha 1';

            const result = await updateItem('employees', employeeId, { 
                orgPositionId: slotKey,
                jobTitle: title,
                sector: sector,
                assignedMachine: machineTarget
            });
            console.log('Update result:', result);

            setSelectingFor(null);
            reloadData();
        } catch (error: any) {
            console.error('Error assigning employee:', error);
            alert(`Falha ao vincular funcionário: ${error.message || 'Erro desconhecido'}. Verifique sua conexão ou permissões.`);
        } finally {
            setIsUpdating(false);
        }
    };

    const card = (s: any, sector: string) => (
        <StaticShiftCard
            key={s.key}
            shiftKey={s.key} defaultTime={s.def} slots={s.slots}
            employees={employees} shiftTimes={shiftTimes}
            onEditShiftTime={handleEditShiftTime}
            onAddEmployee={(slotKey) => handleAddEmployee(slotKey, s.slots.find((x: any) => x.key === slotKey)?.title || '', sector)}
            onUnassign={handleUnassign}
            onAddSlot={handleAddSlot}
            onDeleteShift={handleDeleteShift}
            onDeleteSlot={handleDeleteSlot}
        />
    );

    const col: React.CSSProperties = { display: 'flex', flexDirection: 'column', alignItems: 'center' };

    return (
        <div className="org-scroll-wrapper" style={{ overflow: 'auto', padding: '24px', background: '#f8fafc', minHeight: '600px' }}>
            <style>
                {`
                    @media print {
                        @page { size: A4 landscape !important; }
                    }
                `}
            </style>
            
            {/* Local Toast System */}
            {toast && (
                <div className="fixed top-4 right-4 z-[9999] bg-[#002060] text-white px-4 py-3 rounded-lg shadow-xl border border-blue-500 font-bold text-xs animate-fadeIn pointer-events-auto">
                    {toast.message}
                </div>
            )}

            <style dangerouslySetInnerHTML={{ __html: `
                @media print {
                    .no-print { display: none !important; }
                    html, body { 
                        background: white !important; 
                        padding: 0 !important; 
                        margin: 0 !important; 
                    }
                    /* Reset wrappers for print to ensure full width and no margins */
                    .app-container,
                    .main-content,
                    .main-content > div,
                    .app-container > main,
                    div.p-4,
                    div.p-8,
                    .min-h-screen {
                        display: block !important;
                        width: 100% !important;
                        padding: 0 !important;
                        margin: 0 !important;
                        position: static !important;
                        border: none !important;
                        box-shadow: none !important;
                    }
                    .org-scroll-wrapper { 
                        overflow: visible !important; 
                        padding: 0 !important; 
                        background: white !important;
                        width: 100% !important;
                        height: auto !important;
                    }
                    .org-sheet-container {
                        border: none !important;
                        box-shadow: none !important;
                        padding: 0 !important;
                        width: 100% !important;
                        max-width: 100% !important;
                        margin: 0 !important;
                    }
                    .org-container { 
                        display: flex !important;
                        padding: 0 !important; 
                        background: white !important; 
                        width: 100% !important;
                    }
                    .print-modal-container {
                        position: absolute !important;
                        top: 0 !important;
                        left: 0 !important;
                        width: 100% !important;
                        height: auto !important;
                        min-height: 100% !important;
                        background: white !important;
                        align-items: flex-start !important;
                        z-index: 9999 !important;
                    }
                    .print-modal-content {
                        height: auto !important;
                        overflow: visible !important;
                        box-shadow: none !important;
                        border: none !important;
                    }
                    .print-section {
                        height: auto !important;
                        overflow: visible !important;
                    }
                    @page { 
                        size: A4; 
                        margin: 5mm; 
                    }
                    * { 
                        -webkit-print-color-adjust: exact !important; 
                        print-color-adjust: exact !important; 
                        box-shadow: none !important; 
                    }
                }

                .is-capturing .no-print {
                    display: none !important;
                }
                .is-capturing {
                    padding: 24px !important;
                    margin: 0 auto !important;
                    box-shadow: none !important;
                    border: 2px solid #002060 !important;
                    border-radius: 8px !important;
                    width: max-content !important;
                    min-width: 1240px !important;
                    max-width: max-content !important;
                }
            `}} />
            
            <div id="org-chart-sheet" className="w-max min-w-[1240px] mx-auto bg-white border-2 border-[#002060] rounded-xl shadow-lg p-6 org-sheet-container relative">
                
                {/* CABEÇALHO PADRÃO ITA */}
                <div className="grid grid-cols-12 border border-[#002060]">
                    <div className="col-span-3 bg-white p-3 flex items-center justify-center border-r border-[#002060]">
                        <img src="/ita-acos-logo.png" alt="Logo Grupo Ita Aços" className="h-14 md:h-16 object-contain" style={{ maxHeight: '60px' }} />
                    </div>

                    <div className="col-span-6 bg-white p-3 flex flex-col justify-center text-center gap-1">
                        <h2 className="text-xl md:text-2xl font-black uppercase tracking-wider text-[#002060] leading-none">
                            Organograma Setorial
                        </h2>
                        <p className="text-[13px] font-extrabold text-slate-500 uppercase mt-0.5">
                            Setor Laminação e Trefilação
                        </p>
                    </div>

                    <div className="col-span-3 bg-[#002060] text-white p-3 flex flex-col justify-center text-center font-bold">
                        <div className="text-[10px] font-black text-slate-300 uppercase">Data de Emissão</div>
                        <div className="text-lg font-black mt-0.5">{new Date().toLocaleDateString('pt-BR')}</div>
                    </div>
                </div>

                {/* METADATA BLOCK CONECTADO */}
                <div className="grid grid-cols-3 border-x border-b border-[#002060] mb-6 text-center font-bold text-xs uppercase text-[#002060]">
                    <div className="p-2 border-r border-[#002060] bg-slate-50/50">
                        <span className="text-[10px] text-slate-500 font-extrabold block">Colaboradores Ativos</span>
                        <span className="text-sm font-black">{assignedCount}</span>
                    </div>
                    <div className="p-2 border-r border-[#002060] bg-slate-50/50">
                        <span className="text-[10px] text-slate-500 font-extrabold block">Vagas Disponíveis</span>
                        <span className="text-sm font-black text-blue-600">{vacanciesCount}</span>
                    </div>
                    <div className="p-2 bg-slate-50/50">
                        <span className="text-[10px] text-slate-500 font-extrabold block">Status</span>
                        <span className="text-sm font-black text-emerald-600">Atualizado</span>
                    </div>
                </div>

                {/* Botão sob a tabela (Apenas na tela) */}
                <div className="flex justify-end mb-6 no-print gap-2">
                    <button 
                        onClick={copyToClipboard}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-lg font-bold transition shadow flex items-center gap-2 text-xs uppercase tracking-wider"
                    >
                        <CheckCircleIcon className="h-4 w-4" />
                        Copiar Imagem (Zap)
                    </button>
                    <button 
                        onClick={handlePrint}
                        className="bg-[#002060] hover:bg-[#0A2A3D] text-white px-5 py-2.5 rounded-lg font-bold transition shadow flex items-center gap-2 text-xs uppercase tracking-wider"
                    >
                        <PrinterIcon className="h-4 w-4" />
                        Imprimir Organograma
                    </button>
                </div>

                <div className="org-container" style={col}>

                <BlueLabelBox label="SETOR LAMINAÇÃO" />
                <VLine />
{(() => {
                    const admShifts = Object.values(dynamicShifts).filter((s: any) => s.key.startsWith('adm'));

                    
                    const maquinasShifts = admShifts.slice(0, 2);
                    const qualShifts = admShifts.slice(2);

                    return (
                        <div style={{ display: 'flex', width: '100%', gap: 48, alignItems: 'flex-start', justifyContent: 'center' }}>
                            
                            {/* BRANCH 1: MÁQUINAS */}
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 2 }}>
                                <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
                                    <div className="org-hline" style={{ position: 'absolute', top: 0, left: '50%', right: -24, height: 2, background: '#000' }} />
                                    <div className="org-vline" style={{ width: 2, height: 24, background: '#000', zIndex: 1 }} />
                                </div>
                                <BlueLabelBox label="MÁQUINAS" />
                                <button onClick={() => handleAddShift('adm')} className="no-print" style={{ marginTop: 8, marginBottom: 8, fontSize: 10, fontWeight: 'bold', color: '#16a34a', background: '#f0fdf4', border: '1px solid #16a34a', borderRadius: 4, padding: '2px 8px', cursor: 'pointer' }}>+ Novo Turno</button>
                                {maquinasShifts.length > 0 && <VLine />}
                                {maquinasShifts.length > 0 && (
                                    <div style={{ display: 'flex', width: '100%', gap: 24, alignItems: 'flex-start', justifyContent: 'center' }}>
                                        {maquinasShifts.map((s: any, idx, arr) => {
                                            let hlineStyle: any = { position: 'absolute', top: 0, height: 2, background: '#000' };
                                            if (arr.length === 1) hlineStyle = { display: 'none' };
                                            else if (idx === 0) hlineStyle = { left: '50%', right: -12, ...hlineStyle };
                                            else hlineStyle = { left: -12, right: '50%', ...hlineStyle };
                                            
                                            return (
                                                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center' }} key={s.key}>
                                                    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
                                                        <div className="org-hline" style={hlineStyle} />
                                                        <div className="org-vline" style={{ width: 2, height: 24, background: '#000', zIndex: 1 }} />
                                                    </div>
                                                    {card(s, 'ADMINISTRAÇÃO')}
                                                    
                                                    {idx === 0 && (
                                                        <>
                                                            <div style={{ width: 2, height: 24, background: '#000' }} />
                                                            <div style={{ display: 'flex', gap: 24, alignItems: 'flex-start', justifyContent: 'center' }}>
                                                                <div style={col}>
                                                                    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
                                                                        <div className="org-hline" style={{ position: 'absolute', top: 0, left: '50%', right: -12, height: 2, background: '#000' }} />
                                                                        <div className="org-vline" style={{ width: 2, height: 24, background: '#000', zIndex: 1 }} />
                                                                    </div>
                                                                    <BlueLabelBox label="TREFILA 1" />
                                                                    <button onClick={() => handleAddShift('tr1')} className="no-print" style={{ marginTop: 8, marginBottom: 8, fontSize: 10, fontWeight: 'bold', color: '#16a34a', background: '#f0fdf4', border: '1px solid #16a34a', borderRadius: 4, padding: '2px 8px', cursor: 'pointer' }}>+ Novo Turno</button>
                                                                    <VLine />
                                                                    {Object.values(dynamicShifts).filter((ms: any) => ms.key.startsWith('tr1')).map((ms: any, midx, marr) => (
                                                                        <React.Fragment key={ms.key}>
                                                                            {card(ms, 'TREFILA 1')}
                                                                            {midx < marr.length - 1 && <VLine />}
                                                                        </React.Fragment>
                                                                    ))}
                                                                </div>
                                                                
                                                                <div style={col}>
                                                                    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
                                                                        <div className="org-hline" style={{ position: 'absolute', top: 0, left: -12, right: '50%', height: 2, background: '#000' }} />
                                                                        <div className="org-vline" style={{ width: 2, height: 24, background: '#000', zIndex: 1 }} />
                                                                    </div>
                                                                    <BlueLabelBox label="MALHA" />
                                                                    <button onClick={() => handleAddShift('malha')} className="no-print" style={{ marginTop: 8, marginBottom: 8, fontSize: 10, fontWeight: 'bold', color: '#16a34a', background: '#f0fdf4', border: '1px solid #16a34a', borderRadius: 4, padding: '2px 8px', cursor: 'pointer' }}>+ Novo Turno</button>
                                                                    <VLine />
                                                                    {Object.values(dynamicShifts).filter((ms: any) => ms.key.startsWith('malha')).map((ms: any, midx, marr) => (
                                                                        <React.Fragment key={ms.key}>
                                                                            {card(ms, 'MALHA')}
                                                                            {midx < marr.length - 1 && <VLine />}
                                                                        </React.Fragment>
                                                                    ))}
                                                                </div>
                                                            </div>
                                                        </>
                                                    )}

                                                    {idx === 1 && (
                                                        <>
                                                            <div style={{ width: 2, height: 24, background: '#000' }} />
                                                            <div style={{ display: 'flex', gap: 24, alignItems: 'flex-start', justifyContent: 'center' }}>
                                                                <div style={col}>
                                                                    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
                                                                        <div className="org-hline" style={{ position: 'absolute', top: 0, left: '50%', right: -12, height: 2, background: '#000' }} />
                                                                        <div className="org-vline" style={{ width: 2, height: 24, background: '#000', zIndex: 1 }} />
                                                                    </div>
                                                                    <BlueLabelBox label="TRELIÇA 1" />
                                                                    <button onClick={() => handleAddShift('tc1')} className="no-print" style={{ marginTop: 8, marginBottom: 8, fontSize: 10, fontWeight: 'bold', color: '#16a34a', background: '#f0fdf4', border: '1px solid #16a34a', borderRadius: 4, padding: '2px 8px', cursor: 'pointer' }}>+ Novo Turno</button>
                                                                    <VLine />
                                                                    {Object.values(dynamicShifts).filter((ms: any) => ms.key.startsWith('tc1')).map((ms: any, midx, marr) => (
                                                                        <React.Fragment key={ms.key}>
                                                                            {card(ms, 'TRELIÇA 1')}
                                                                            {midx < marr.length - 1 && <VLine />}
                                                                        </React.Fragment>
                                                                    ))}
                                                                </div>
                                                                
                                                                <div style={col}>
                                                                    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
                                                                        <div className="org-hline" style={{ position: 'absolute', top: 0, left: -12, right: '50%', height: 2, background: '#000' }} />
                                                                        <div className="org-vline" style={{ width: 2, height: 24, background: '#000', zIndex: 1 }} />
                                                                    </div>
                                                                    <BlueLabelBox label="TRELIÇA 2" />
                                                                    <button onClick={() => handleAddShift('tc2')} className="no-print" style={{ marginTop: 8, marginBottom: 8, fontSize: 10, fontWeight: 'bold', color: '#16a34a', background: '#f0fdf4', border: '1px solid #16a34a', borderRadius: 4, padding: '2px 8px', cursor: 'pointer' }}>+ Novo Turno</button>
                                                                    <VLine />
                                                                    {Object.values(dynamicShifts).filter((ms: any) => ms.key.startsWith('tc2')).map((ms: any, midx, marr) => (
                                                                        <React.Fragment key={ms.key}>
                                                                            {card(ms, 'TRELIÇA 2')}
                                                                            {midx < marr.length - 1 && <VLine />}
                                                                        </React.Fragment>
                                                                    ))}
                                                                </div>
                                                            </div>
                                                        </>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                            {/* BRANCH 2: QUALIDADE */}
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1 }}>
                                <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
                                    <div className="org-hline" style={{ position: 'absolute', top: 0, left: -24, right: '50%', height: 2, background: '#000' }} />
                                    <div className="org-vline" style={{ width: 2, height: 24, background: '#000', zIndex: 1 }} />
                                </div>
                                <BlueLabelBox label="SISTEMA DE QUALIDADE" />
                                <button onClick={() => handleAddShift('adm')} className="no-print" style={{ marginTop: 8, marginBottom: 8, fontSize: 10, fontWeight: 'bold', color: '#16a34a', background: '#f0fdf4', border: '1px solid #16a34a', borderRadius: 4, padding: '2px 8px', cursor: 'pointer' }}>+ Novo Turno</button>
                                {qualShifts.length > 0 && <VLine />}
                                {qualShifts.length > 0 && (
                                    <div style={{ display: 'flex', width: '100%', gap: 24, alignItems: 'flex-start', justifyContent: 'center' }}>
                                        {qualShifts.map((s: any, idx, arr) => {
                                            let hlineStyle: any = { position: 'absolute', top: 0, height: 2, background: '#000' };
                                            if (arr.length === 1) hlineStyle = { display: 'none' };
                                            else if (idx === 0) hlineStyle = { left: '50%', right: -12, ...hlineStyle };
                                            else if (idx === arr.length - 1) hlineStyle = { left: -12, right: '50%', ...hlineStyle };
                                            else hlineStyle = { left: -12, right: -12, ...hlineStyle };
                                            
                                            return (
                                                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center' }} key={s.key}>
                                                    <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%' }}>
                                                        <div className="org-hline" style={hlineStyle} />
                                                        <div className="org-vline" style={{ width: 2, height: 24, background: '#000', zIndex: 1 }} />
                                                    </div>
                                                    {card(s, 'ADMINISTRAÇÃO')}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>

                        </div>
                    );
                })()}
            {/* Employee Selection Overlay */}
            {selectingFor && (
                <div className="fixed inset-0 bg-black/50 z-[100] flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md flex flex-col max-h-[80vh]">
                        <div className="p-6 border-b flex justify-between items-center bg-slate-50 rounded-t-2xl">
                            <div className="flex-1">
                                <h3 className="font-bold text-slate-800 text-lg">Vincular Colaborador</h3>
                                <p className="text-xs text-slate-500 uppercase font-black tracking-tight mt-1">
                                    {selectingFor.sector} — <span className="text-blue-600">{selectingFor.title}</span>
                                </p>
                            </div>
                            <button onClick={() => setSelectingFor(null)} className="p-2 hover:bg-slate-200 rounded-full transition-colors">
                                <XIcon className="h-6 w-6 text-slate-400" />
                            </button>
                        </div>
                        
                        <div className="p-4 bg-white sticky top-0 z-10">
                            <div className="relative">
                                <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-slate-400" />
                                <input 
                                    type="text" 
                                    placeholder="Buscar por nome..." 
                                    className="w-full pl-10 pr-4 py-3 border border-slate-200 rounded-xl focus:ring-4 focus:ring-blue-100 focus:border-blue-400 outline-none transition-all"
                                    value={searchTerm}
                                    onChange={(e) => setSearchTerm(e.target.value)}
                                    autoFocus
                                />
                            </div>
                        </div>
                        
                        <div className="flex-1 overflow-auto p-3 space-y-1">
                            {employees
                                .filter(e => e.active) // Only active
                                .filter(e => e.name.toLowerCase().includes(searchTerm.toLowerCase()))
                                .length > 0 ? (
                                    employees
                                        .filter(e => e.active)
                                        .filter(e => e.name.toLowerCase().includes(searchTerm.toLowerCase()))
                                        .sort((a,b) => a.name.localeCompare(b.name))
                                        .map(e => {
                                            const isCurrentlyAssigned = !!e.orgPositionId;
                                            return (
                                                <button 
                                                    key={e.id}
                                                    disabled={isUpdating}
                                                    onClick={async () => {
                                                        if (isCurrentlyAssigned && !confirm(`${e.name} já possui um cargo. Deseja movê-lo para esta nova posição?`)) return;
                                                        await confirmAssignment(e.id);
                                                    }}
                                                    className={`w-full text-left p-3 hover:bg-blue-50 rounded-xl flex items-center gap-4 group transition-all border border-transparent hover:border-blue-100 ${isUpdating ? 'opacity-50 cursor-wait' : ''}`}
                                                >
                                                    <div className="h-12 w-12 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 font-bold group-hover:bg-blue-100 group-hover:text-blue-600 overflow-hidden shrink-0 border border-slate-200">
                                                        {e.photoUrl ? <img src={e.photoUrl} className="h-full w-full object-cover" /> : e.name.charAt(0)}
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <p className="font-bold text-slate-800 group-hover:text-blue-800 truncate">{e.name}</p>
                                                        <p className="text-[10px] text-slate-500 uppercase font-medium">
                                                            {isCurrentlyAssigned ? `${e.jobTitle} • ${e.sector}` : 'Disponível / Sem Cargo'}
                                                        </p>
                                                    </div>
                                                    {isCurrentlyAssigned && (
                                                        <div className="text-[10px] bg-slate-100 text-slate-500 px-2 py-1 rounded font-bold uppercase group-hover:bg-blue-200 group-hover:text-blue-700">Mover</div>
                                                    )}
                                                </button>
                                            );
                                        })
                                ) : (
                                    <div className="text-center py-12 px-6">
                                        <div className="bg-slate-50 w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-4">
                                            <SearchIcon className="h-10 w-10 text-slate-200" />
                                        </div>
                                        <p className="text-slate-400 font-medium">Nenhum colaborador encontrado com "{searchTerm}"</p>
                                        <button 
                                            onClick={() => { setSelectingFor(null); triggerAddEmployee(selectingFor.slotKey, selectingFor.sector); }}
                                            className="mt-6 px-6 py-2 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 transition"
                                        >
                                            + Cadastrar Novo
                                        </button>
                                    </div>
                                )
                            }
                        </div>
                        <div className="p-4 bg-slate-50 border-t rounded-b-2xl text-[10px] text-center text-slate-400 uppercase font-black tracking-widest">
                            Lista de Colaboradores MSM
                        </div>
                    </div>
                </div>
            )}
        </div>
    </div>
    </div>
    );
};





const EmployeeSelfDashboard: React.FC<{
    employee: Employee;
    absences: EmployeeAbsence[];
    vacations: EmployeeVacation[];
    evaluations: Evaluation[];
    onOpenModal: (tab: string) => void;
}> = ({ employee, absences, vacations, evaluations, onOpenModal }) => {
    const [pendingTasksCount, setPendingTasksCount] = useState(0);
    const [epiRequests, setEpiRequests] = useState<EpiRequest[]>([]);
    const [monthlyChaEvals, setMonthlyChaEvals] = useState<MonthlyChaEvaluation[]>([]);
    const [myAttitudeActions, setMyAttitudeActions] = useState<EmployeeAttitudeAction[]>([]);
    const [myDailyFeedbacks, setMyDailyFeedbacks] = useState<EmployeeDailyFeedback[]>([]);
    const [myEngagement, setMyEngagement] = useState<MonthlyEngagementSummary | null>(null);
    const [myBestRecords, setMyBestRecords] = useState<PersonalBestRecord[]>([]);
    const [showInconsistencies, setShowInconsistencies] = useState(false);
    const [isMyDataModalOpen, setIsMyDataModalOpen] = useState(false);
    const [isChaModalOpen, setIsChaModalOpen] = useState(false);

    // Modal de Melhoria / Limpeza / Organização (Pontos na Atitude)
    const [isAttitudeModalOpen, setIsAttitudeModalOpen] = useState(false);
    const [attCategory, setAttCategory] = useState<AttitudeActionCategory>('melhoria');
    const [attDescription, setAttDescription] = useState('');
    const [attPhotoFile, setAttPhotoFile] = useState<File | null>(null);
    const [attPhotoPreview, setAttPhotoPreview] = useState<string>('');
    const [submittingAttitude, setSubmittingAttitude] = useState(false);

    // Modal de Requisição de Peças e Ferramentas
    const [isPartModalOpen, setIsPartModalOpen] = useState(false);
    const [selectedPartCatId, setSelectedPartCatId] = useState<string>('ferramenta');
    const [partItemName, setPartItemName] = useState('');
    const [partQty, setPartQty] = useState<number>(1);
    const [partMachine, setPartMachine] = useState<string>(employee.assignedMachine || '');
    const [partPriority, setPartPriority] = useState<'Normal' | 'Urgente'>('Normal');
    const [partNotes, setPartNotes] = useState('');
    const [submittingPart, setSubmittingPart] = useState(false);

    // Modal de Requisição de EPI
    const [isEpiModalOpen, setIsEpiModalOpen] = useState(false);
    const [selectedEpiId, setSelectedEpiId] = useState<string>('oculos');
    const [customEpiName, setCustomEpiName] = useState('');
    const [epiQty, setEpiQty] = useState<number>(1);
    const [epiSize, setEpiSize] = useState('');
    const [epiNotes, setEpiNotes] = useState('');
    const [submittingEpi, setSubmittingEpi] = useState(false);
    const [epiSuccessMsg, setEpiSuccessMsg] = useState('');

    useEffect(() => {
        const loadPortalData = async () => {
            try {
                const [allProblems, allEpi, allCha, allAtt, allFbs, allUsers, allLogs, allShifts, allOps] = await Promise.all([
                    fetchTable<KaizenProblem>('kaizen_problems'),
                    loadEpiRequests(),
                    loadMonthlyChaEvaluations(),
                    loadAttitudeActions(),
                    loadDailyFeedbacks(),
                    fetchTable<User>('app_users').catch(() => []),
                    fetchTable<UserAccessLog>('user_access_logs').catch(() => []),
                    fetchTable<ShiftReport>('shift_reports').catch(() => []),
                    fetchTable<ProductionOrderData>('production_orders').catch(() => []),
                ]);
                const myTasks = allProblems.filter(p => {
                    const isResponsibleId = p.responsibleIds?.includes(employee.id);
                    const isResponsibleName = p.responsible && p.responsible.includes(employee.name);
                    return (isResponsibleId || isResponsibleName) && p.status !== 'Resolvido';
                });
                setPendingTasksCount(myTasks.length);
                setEpiRequests(allEpi.filter(r => r.employeeId === employee.id));
                setMonthlyChaEvals(
                    allCha
                        .filter(ev => ev.employeeId === employee.id)
                        .sort((a, b) => b.month.localeCompare(a.month))
                );
                setMyAttitudeActions(allAtt.filter(a => a.employeeId === employee.id));
                setMyDailyFeedbacks(allFbs.filter(f => f.employeeId === employee.id));
                const linkedUser = allUsers.find(
                    u =>
                        u.employeeId === employee.id ||
                        (u.username && employee.name && employee.name.toLowerCase().startsWith(u.username.toLowerCase()))
                );
                const myLogs = linkedUser
                    ? allLogs.filter(
                        l =>
                            l.userId === linkedUser.id ||
                            l.username?.toLowerCase() === linkedUser.username.toLowerCase()
                    )
                    : [];
                setMyEngagement(computeMonthlyEngagement(myLogs, getCurrentMonthKey()));
                setMyBestRecords(computeEmployeeBestRecords(employee.name, linkedUser?.username, allShifts, allOps));
            } catch (e) {
                console.error('Error fetching employee portal data', e);
            }
        };
        loadPortalData();
    }, [employee.id, employee.name]);

    // Separar Faltas vs Atrasos — ordenados sempre da data mais antiga para a mais recente
    const myAtrasos = useMemo(
        () =>
            absences
                .filter(a => String(a.type || '').toLowerCase().includes('atraso'))
                .sort((a, b) => String(a.startDate || '').localeCompare(String(b.startDate || ''))),
        [absences]
    );
    const myFaltas = useMemo(
        () =>
            absences
                .filter(a => !String(a.type || '').toLowerCase().includes('atraso'))
                .sort((a, b) => String(a.startDate || '').localeCompare(String(b.startDate || ''))),
        [absences]
    );

    // Calcular saldo/resumo de Férias alinhado à regra CLT (30d por período aquisitivo, ignorando Canceladas)
    const vacationSummary = useMemo(() => {
        const validVacs = vacations
            .filter(v => v.status !== 'Cancelada')
            .sort((a, b) => String(a.startDate || '').localeCompare(String(b.startDate || '')));

        const periodMap: Record<string, number> = {};
        let nextAcqDate: Date | null = null;
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        if (employee.admissionDate) {
            const parts = employee.admissionDate.split('T')[0].split('-');
            if (parts.length === 3) {
                const admDate = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
                if (today.getTime() >= admDate.getTime()) {
                    let y = admDate.getFullYear();
                    while (new Date(y, admDate.getMonth(), admDate.getDate()).getTime() <= today.getTime()) {
                        const clt = getCltPeriodInfo(employee.admissionDate, String(y));
                        if (clt.isAcquired) {
                            periodMap[String(y)] = 0;
                        } else if (clt.acqEnd) {
                            nextAcqDate = clt.acqEnd;
                        }
                        y++;
                    }
                }
            }
        }

        let usedDays = 0;
        validVacs.forEach(v => {
            const d = Math.max(0, getDurationDays(v.startDate, v.endDate));
            usedDays += d;
            const p = (v.period || String(v.startDate || '').slice(0, 4) || 'Atual').trim();
            periodMap[p] = (periodMap[p] || 0) + d;
        });

        const periods = Object.keys(periodMap).sort((a, b) => a.localeCompare(b));
        const remaining =
            periods.length > 0
                ? periods.reduce((acc, p) => acc + Math.max(0, 30 - periodMap[p]), 0)
                : 0;

        // Período adquirido mais antigo que ainda tem saldo em haver
        const openPeriodKey = periods.find(p => Math.max(0, 30 - periodMap[p]) > 0) || null;
        const openPeriodClt = openPeriodKey ? getCltPeriodInfo(employee.admissionDate, openPeriodKey) : null;
        const dueDate = openPeriodClt?.concessiveDeadline || null;
        const isOverdue = Boolean(dueDate && dueDate.getTime() < today.getTime());

        // Última férias tirada (Gozada ou Vendida)
        const takenVacs = validVacs.filter(v => v.status === 'Gozada' || v.status === 'Vendida');
        const lastTaken = takenVacs.length > 0 ? takenVacs[takenVacs.length - 1] : null;

        const upcoming = validVacs.find(v => v.status === 'Agendada' || v.status === 'Programada' || v.status === 'Em Gozo');
        return {
            usedDays,
            remaining,
            upcoming,
            lastTaken,
            dueDate,
            isOverdue,
            nextAcqDate,
            totalRecords: validVacs.length,
            validVacs,
        };
    }, [vacations, employee.admissionDate]);

    const latestEvalScore = useMemo(() => {
        if (!evaluations.length) return null;
        const sorted = [...evaluations].sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
        return sorted[0]?.averageScore ?? null;
    }, [evaluations]);

    const pendingEpiCount = useMemo(
        () => epiRequests.filter(r => r.status === 'pendente').length,
        [epiRequests]
    );

    const selectedCatalog = EPI_CATALOG.find(c => c.id === selectedEpiId) || EPI_CATALOG[0];

    const currentMonthKey = getCurrentMonthKey();
    const currentMonthBonus = useMemo(
        () =>
            Number(
                myAttitudeActions
                    .filter(a => a.month === currentMonthKey && a.status === 'aprovada')
                    .reduce((acc, a) => acc + (a.bonusPoints || 0), 0)
                    .toFixed(1)
            ),
        [myAttitudeActions, currentMonthKey]
    );

    const handleAttitudePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setAttPhotoFile(file);
        const reader = new FileReader();
        reader.onload = () => setAttPhotoPreview(String(reader.result || ''));
        reader.readAsDataURL(file);
    };

    const handleSubmitAttitudeAction = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!attDescription.trim()) return;
        setSubmittingAttitude(true);
        try {
            let photoUrl: string | undefined;
            if (attPhotoFile) {
                try {
                    const resized = await resizeImage(attPhotoFile, 1000, 0.72);
                    const ext = resized.name.split('.').pop() || 'jpg';
                    const path = `attitude/${employee.id}_${Date.now()}.${ext}`;
                    const uploaded = await uploadFile('kb-files', path, resized);
                    if (uploaded) photoUrl = uploaded;
                } catch (uploadErr) {
                    console.warn('Falha ao subir foto da melhoria, salvando sem foto:', uploadErr);
                }
            }

            const updatedAll = await createAttitudeAction({
                employeeId: employee.id,
                employeeName: employee.name,
                sector: employee.sector,
                category: attCategory,
                description: attDescription,
                photoUrl,
            });
            setMyAttitudeActions(updatedAll.filter(a => a.employeeId === employee.id));
            setIsAttitudeModalOpen(false);
            setAttDescription('');
            setAttPhotoFile(null);
            setAttPhotoPreview('');
            setEpiSuccessMsg('🌟 Registro enviado! O gestor vai validar para somar pontos na sua Atitude!');
            setTimeout(() => setEpiSuccessMsg(''), 4500);
        } catch (err) {
            console.error(err);
            alert('Erro ao enviar registro de melhoria.');
        } finally {
            setSubmittingAttitude(false);
        }
    };

    const handleSubmitPartRequest = async (e: React.FormEvent) => {
        e.preventDefault();
        const cat = PARTS_TOOLS_CATALOG.find(c => c.id === selectedPartCatId) || PARTS_TOOLS_CATALOG[0];
        const finalName = partItemName.trim()
            ? `${cat.label}: ${partItemName.trim()}`
            : cat.label;
        setSubmittingPart(true);
        try {
            const updatedAll = await createEpiRequest({
                requestType: 'peca_ferramenta',
                employeeId: employee.id,
                employeeName: employee.name,
                sector: employee.sector,
                jobTitle: employee.jobTitle,
                machine: partMachine || employee.assignedMachine,
                priority: partPriority,
                item: finalName,
                quantity: partQty,
                notes: partNotes,
            });
            setEpiRequests(updatedAll.filter(r => r.employeeId === employee.id));
            setIsPartModalOpen(false);
            setPartItemName('');
            setPartQty(1);
            setPartPriority('Normal');
            setPartNotes('');
            setEpiSuccessMsg(`🔧 Pedido de ${finalName} registrado! Aguarde o atendimento.`);
            setTimeout(() => setEpiSuccessMsg(''), 4000);
        } catch (err) {
            console.error(err);
            alert('Erro ao enviar requisição de peça/ferramenta.');
        } finally {
            setSubmittingPart(false);
        }
    };

    const handleSubmitEpi = async (e: React.FormEvent) => {
        e.preventDefault();
        const itemLabel = selectedEpiId === 'outro' ? (customEpiName.trim() || 'Outro EPI') : selectedCatalog.label;
        setSubmittingEpi(true);
        try {
            const updatedAll = await createEpiRequest({
                employeeId: employee.id,
                employeeName: employee.name,
                sector: employee.sector,
                jobTitle: employee.jobTitle,
                item: itemLabel,
                quantity: epiQty,
                size: epiSize,
                notes: epiNotes,
            });
            setEpiRequests(updatedAll.filter(r => r.employeeId === employee.id));
            setIsEpiModalOpen(false);
            setCustomEpiName('');
            setEpiQty(1);
            setEpiSize('');
            setEpiNotes('');
            setEpiSuccessMsg(`Requisição de ${itemLabel} enviada! Aguarde a entrega.`);
            setTimeout(() => setEpiSuccessMsg(''), 4000);
        } catch (err) {
            console.error(err);
            alert('Erro ao enviar requisição de EPI.');
        } finally {
            setSubmittingEpi(false);
        }
    };

    const fmtDate = (iso?: string) => {
        if (!iso) return '—';
        const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
        return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
    };

    const fmtDateShort = (isoOrDate?: string | Date | null) => {
        if (!isoOrDate) return '—';
        if (isoOrDate instanceof Date) {
            return `${String(isoOrDate.getDate()).padStart(2, '0')}/${String(isoOrDate.getMonth() + 1).padStart(2, '0')}/${String(isoOrDate.getFullYear()).slice(-2)}`;
        }
        const m = isoOrDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
        return m ? `${m[3]}/${m[2]}/${m[1].slice(-2)}` : isoOrDate;
    };

    return (
        <div className="max-w-3xl mx-auto space-y-3 pb-10">
            {/* Feedback Toast */}
            {epiSuccessMsg && (
                <div className="p-3 rounded-xl bg-emerald-600 text-white text-xs font-black flex items-center gap-2 shadow-md">
                    <CheckCircleIcon className="h-4 w-4 shrink-0" />
                    <span>{epiSuccessMsg}</span>
                </div>
            )}

            {/* Cabeçalho Compacto do Colaborador com Pontuação em Destaque */}
            {(() => {
                const latestCha = monthlyChaEvals[0] || null;
                const monthFbPts = Number(
                    myDailyFeedbacks
                        .filter(f => f.month === currentMonthKey)
                        .reduce((acc, f) => acc + (Number(f.points) || 0), 0)
                        .toFixed(1)
                );
                const totalMonthExtra = Number((monthFbPts + currentMonthBonus).toFixed(1));
                return (
                    <div className="bg-gradient-to-r from-[#0F3F5C] to-[#1a5f8a] rounded-2xl p-3.5 text-white shadow-md flex items-center gap-3">
                        <div className="h-12 w-12 rounded-full border-2 border-white/40 shadow overflow-hidden bg-white/10 shrink-0 flex items-center justify-center">
                            {employee.photoUrl
                                ? <img src={employee.photoUrl} className="h-full w-full object-cover" />
                                : <span className="text-xl font-black">{employee.name.charAt(0)}</span>}
                        </div>
                        <div className="min-w-0 flex-1">
                            <h2 className="text-base sm:text-xl font-black leading-tight truncate !text-white">
                                Olá, {employee.name.split(' ')[0]}!
                            </h2>
                            <p className="text-[10px] text-sky-200 font-bold uppercase tracking-wider truncate mt-0.5">
                                {employee.jobTitle || 'Colaborador'} • {employee.sector}
                            </p>
                        </div>

                        {/* Selo de Pontuação bem visível ao lado do nome */}
                        <button
                            type="button"
                            onClick={() => setIsChaModalOpen(true)}
                            className={`relative shrink-0 border rounded-xl px-2.5 py-1.5 text-right active:scale-95 transition cursor-pointer ${
                                (myDailyFeedbacks.some(f => !f.acknowledgedAt) || monthlyChaEvals.some(ev => !ev.acknowledgedAt))
                                    ? 'bg-red-600/90 hover:bg-red-600 border-red-300 shadow-[0_0_16px_rgba(239,68,68,0.85)] animate-pulse'
                                    : 'bg-white/15 hover:bg-white/25 border-white/30'
                            }`}
                            title="Toque para ver sua avaliação e feedbacks"
                        >
                            {(myDailyFeedbacks.some(f => !f.acknowledgedAt) || monthlyChaEvals.some(ev => !ev.acknowledgedAt)) && (
                                <span className="absolute -top-1.5 -right-1.5 flex h-3.5 w-3.5">
                                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-300 opacity-90" />
                                    <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-red-500 border-2 border-white" />
                                </span>
                            )}
                            <div className="flex items-center justify-end gap-1 leading-none">
                                <span className="text-amber-300 text-xs">★</span>
                                <span className="text-base font-black tabular-nums text-white">
                                    {latestCha ? latestCha.media.toFixed(1) : '—'}
                                </span>
                                <span className="text-[9px] font-bold text-sky-200">/5</span>
                            </div>
                            <div className={`text-[9px] font-black mt-0.5 tabular-nums ${
                                totalMonthExtra > 0
                                    ? 'text-emerald-300'
                                    : totalMonthExtra < 0
                                        ? 'text-rose-300'
                                        : 'text-sky-200'
                            }`}>
                                {totalMonthExtra > 0
                                    ? `⚡ +${totalMonthExtra.toFixed(1)} mês`
                                    : totalMonthExtra < 0
                                        ? `⚡ ${totalMonthExtra.toFixed(1)} mês`
                                        : 'Sua nota'}
                            </div>
                        </button>
                    </div>
                );
            })()}

            {/* Alerta Pulsante de Nova Avaliação CHA Pendente de Leitura */}
            {monthlyChaEvals.some(ev => !ev.acknowledgedAt) && (
                <button
                    type="button"
                    onClick={() => setIsChaModalOpen(true)}
                    className="w-full bg-amber-50 border-2 border-amber-400 rounded-2xl px-3.5 py-3 flex items-center justify-between gap-2.5 text-left shadow-sm active:scale-[0.99] transition cursor-pointer"
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center text-lg shrink-0 animate-pulse">
                            🔔
                        </span>
                        <div className="min-w-0">
                            <div className="text-xs font-black uppercase text-amber-950 truncate">
                                Nova Avaliação CHA aguardando você!
                            </div>
                            <div className="text-[11px] font-bold text-amber-800 truncate">
                                Toque para ler suas notas, confirmar OK e responder
                            </div>
                        </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-black text-[10px] uppercase shrink-0">
                        Ler ›
                    </span>
                </button>
            )}

            {/* Alerta de Pendências Kaizen */}
            {pendingTasksCount > 0 && (
                <button
                    type="button"
                    onClick={() => onOpenModal('tasks')}
                    className="w-full bg-orange-50 border border-orange-300 border-l-4 border-l-orange-500 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-left active:scale-[0.99] transition"
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        <ExclamationIcon className="h-5 w-5 text-orange-600 shrink-0" />
                        <span className="text-xs font-extrabold text-orange-900 truncate">
                            Você tem {pendingTasksCount} pendência(s) atribuída(s)
                        </span>
                    </div>
                    <span className="text-xs font-black text-orange-600 shrink-0">Ver ›</span>
                </button>
            )}

            {/* MENU PRINCIPAL DO COLABORADOR EM LINHAS COMPACTAS */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs divide-y divide-slate-100 overflow-hidden">
                {/* 1. Inconsistências e Férias (expande Faltas, Atrasos e Férias) */}
                <div>
                    <button
                        type="button"
                        onClick={() => setShowInconsistencies(prev => !prev)}
                        className="w-full px-3.5 py-3 flex items-center justify-between gap-2.5 hover:bg-slate-50 active:bg-slate-100 transition text-left cursor-pointer"
                    >
                        <div className="flex items-center gap-3 min-w-0">
                            <span
                                className={`w-9 h-9 rounded-xl flex items-center justify-center text-base shrink-0 ${
                                    myFaltas.length > 0 || myAtrasos.length > 0
                                        ? 'bg-rose-50 text-rose-600'
                                        : 'bg-emerald-50 text-emerald-600'
                                }`}
                            >
                                📋
                            </span>
                            <div className="min-w-0">
                                <div className="font-black text-sm text-slate-900 truncate">Inconsistências e Férias</div>
                                <div className="text-[11px] font-bold text-slate-500 truncate">
                                    <span className={myFaltas.length > 0 ? 'text-rose-600' : 'text-emerald-600'}>
                                        {myFaltas.length} falta(s)
                                    </span>
                                    {' • '}
                                    <span className={myAtrasos.length > 0 ? 'text-amber-600' : 'text-emerald-600'}>
                                        {myAtrasos.length} atraso(s)
                                    </span>
                                    {' • '}
                                    <span className="text-[#0F3F5C]">{vacationSummary.remaining}d férias</span>
                                </div>
                            </div>
                        </div>
                        <span className="text-xs font-black text-slate-400 shrink-0">
                            {showInconsistencies ? '▲' : '▼'}
                        </span>
                    </button>

                    {showInconsistencies && (
                        <div className="px-3.5 pb-3.5 pt-2 bg-slate-50/70 border-t border-slate-100 space-y-3">
                            {/* Faltas */}
                            <div className="space-y-1">
                                <div className="flex items-center justify-between text-[10px] font-black uppercase text-rose-700">
                                    <span>Faltas / Ausências</span>
                                    <span>{myFaltas.length}</span>
                                </div>
                                {myFaltas.length === 0 ? (
                                    <div className="text-xs text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                                        ✅ Nenhuma falta registrada!
                                    </div>
                                ) : (
                                    myFaltas.map(a => {
                                        const parsed = parseAbsenceReason(a.reason);
                                        return (
                                            <div key={a.id} className="text-xs bg-white border border-rose-200 rounded-lg px-2.5 py-2 space-y-1">
                                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                        <span className="font-black text-slate-800">{a.type}</span>
                                                        {parsed.periodMode && (
                                                            <span
                                                                className={`px-1.5 py-0.5 rounded text-[9px] font-black ${
                                                                    parsed.periodMode === 'full_day'
                                                                        ? 'bg-slate-100 text-slate-700'
                                                                        : 'bg-amber-100 text-amber-900'
                                                                }`}
                                                            >
                                                                {parsed.periodMode === 'full_day' ? '☀️ Dia todo' : `🕒 ${parsed.timeLabel}`}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <span className="font-mono text-[10px] font-bold text-rose-700 shrink-0">
                                                        {fmtDate(a.startDate)}
                                                        {a.endDate && a.endDate !== a.startDate ? ` a ${fmtDate(a.endDate)}` : ''}
                                                    </span>
                                                </div>
                                                {parsed.cleanReason && (
                                                    <p className="text-[11px] text-slate-600 font-medium leading-snug whitespace-normal break-words">
                                                        {parsed.cleanReason}
                                                    </p>
                                                )}
                                            </div>
                                        );
                                    })
                                )}
                            </div>

                            {/* Atrasos */}
                            <div className="space-y-1">
                                <div className="flex items-center justify-between text-[10px] font-black uppercase text-amber-700">
                                    <span>Atrasos</span>
                                    <span>{myAtrasos.length}</span>
                                </div>
                                {myAtrasos.length === 0 ? (
                                    <div className="text-xs text-emerald-700 font-bold bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                                        ✅ Nenhum atraso registrado!
                                    </div>
                                ) : (
                                    myAtrasos.map(a => {
                                        const parsed = parseAbsenceReason(a.reason);
                                        return (
                                            <div key={a.id} className="text-xs bg-white border border-amber-200 rounded-lg px-2.5 py-2 space-y-1">
                                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                        <span className="font-black text-slate-800">{a.type}</span>
                                                        {parsed.periodMode && (
                                                            <span className="px-1.5 py-0.5 rounded text-[9px] font-black bg-amber-100 text-amber-900">
                                                                {parsed.periodMode === 'full_day' ? '☀️ Dia todo' : `🕒 ${parsed.timeLabel}`}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <span className="font-mono text-[10px] font-bold text-amber-800 shrink-0">
                                                        {fmtDate(a.startDate)}
                                                    </span>
                                                </div>
                                                {parsed.cleanReason && (
                                                    <p className="text-[11px] text-slate-600 font-medium leading-snug whitespace-normal break-words">
                                                        {parsed.cleanReason}
                                                    </p>
                                                )}
                                            </div>
                                        );
                                    })
                                )}
                            </div>

                            {/* Férias (Resumo Abreviado para Celular) */}
                            <div className="space-y-1.5">
                                <div className="flex items-center justify-between text-[10px] font-black uppercase text-[#0F3F5C]">
                                    <span>Férias</span>
                                    <span>Saldo: {vacationSummary.remaining}d</span>
                                </div>

                                {/* Status: Vencida / A vencer + Data */}
                                <div
                                    className={`px-2.5 py-2 rounded-lg border text-xs font-bold flex items-center justify-between gap-2 ${
                                        vacationSummary.remaining > 0 && vacationSummary.isOverdue
                                            ? 'bg-rose-50 border-rose-300 text-rose-800'
                                            : vacationSummary.remaining > 0
                                                ? 'bg-amber-50 border-amber-200 text-amber-900'
                                                : 'bg-sky-50 border-sky-200 text-[#0F3F5C]'
                                    }`}
                                >
                                    {vacationSummary.remaining > 0 ? (
                                        <>
                                            <span>
                                                {vacationSummary.isOverdue ? '⚠️ Vencida' : '⏰ A vencer'}
                                            </span>
                                            <span className="font-mono font-black">
                                                {vacationSummary.dueDate
                                                    ? fmtDateShort(vacationSummary.dueDate)
                                                    : `${vacationSummary.remaining}d em haver`}
                                            </span>
                                        </>
                                    ) : (
                                        <>
                                            <span>📆 Próx. 30d</span>
                                            <span className="font-mono font-black">
                                                {vacationSummary.nextAcqDate ? fmtDateShort(vacationSummary.nextAcqDate) : 'Em dia'}
                                            </span>
                                        </>
                                    )}
                                </div>

                                {/* Última férias tirada (bem abreviada) */}
                                <div className="px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-[11px] flex items-center justify-between gap-2">
                                    <span className="font-bold text-slate-500 shrink-0">Última tirada:</span>
                                    {vacationSummary.lastTaken ? (() => {
                                        const lt = vacationSummary.lastTaken;
                                        const days = Math.max(0, getDurationDays(lt.startDate, lt.endDate));
                                        return (
                                            <span className="font-black text-slate-800 font-mono text-right">
                                                {lt.status === 'Vendida'
                                                    ? `Abono ${days}d (${fmtDateShort(lt.startDate)})`
                                                    : `${fmtDateShort(lt.startDate)} a ${fmtDateShort(lt.endDate)} (${days}d)`}
                                            </span>
                                        );
                                    })() : (
                                        <span className="text-slate-400 font-semibold">Nenhuma ainda</span>
                                    )}
                                </div>

                                {/* Se houver férias agendada */}
                                {vacationSummary.upcoming && (() => {
                                    const up = vacationSummary.upcoming;
                                    const days = Math.max(0, getDurationDays(up.startDate, up.endDate));
                                    return (
                                        <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] flex items-center justify-between gap-2">
                                            <span className="font-bold text-emerald-700 shrink-0">📅 Agendada:</span>
                                            <span className="font-black text-emerald-900 font-mono text-right">
                                                {fmtDateShort(up.startDate)} a {fmtDateShort(up.endDate)} ({days}d)
                                            </span>
                                        </div>
                                    );
                                })()}
                            </div>
                        </div>
                    )}
                </div>

                {/* 2. Registrar Melhoria / Limpeza / 5S (Pontos na Atitude) */}
                <button
                    type="button"
                    onClick={() => setIsAttitudeModalOpen(true)}
                    className="w-full px-3.5 py-3 flex items-center justify-between gap-3 bg-emerald-50/75 hover:bg-emerald-50 active:bg-emerald-100/70 transition text-left cursor-pointer"
                >
                    <div className="flex items-center gap-3 min-w-0">
                        <span className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center text-lg shrink-0 shadow-xs">
                            🌟
                        </span>
                        <div className="min-w-0">
                            <div className="font-black text-sm text-slate-900 truncate">
                                Melhoria, Limpeza & 5S
                            </div>
                            <div className="text-[11px] text-emerald-800 font-semibold truncate">
                                {currentMonthBonus > 0
                                    ? `Você já ganhou +${currentMonthBonus.toFixed(1)} na Atitude este mês!`
                                    : 'Envie sugestões ou melhorias e ganhe pontos na Atitude'}
                            </div>
                        </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-black text-[11px] uppercase shrink-0">
                        + Pontos
                    </span>
                </button>

                {/* 3. Requisitar EPI */}
                <button
                    type="button"
                    onClick={() => setIsEpiModalOpen(true)}
                    className="w-full px-3.5 py-3 flex items-center justify-between gap-3 bg-amber-50/70 hover:bg-amber-50 active:bg-amber-100/70 transition text-left cursor-pointer"
                >
                    <div className="flex items-center gap-3 min-w-0">
                        <span className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center text-lg shrink-0 shadow-xs">
                            🦺
                        </span>
                        <div className="min-w-0">
                            <div className="font-black text-sm text-slate-900 truncate">Requisitar EPI</div>
                            <div className="text-[11px] text-amber-800 font-semibold truncate">
                                Óculos, Botina, Calças, Camiseta, Luvas, Mangote
                            </div>
                        </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 font-black text-[11px] uppercase shrink-0">
                        + Pedir
                    </span>
                </button>

                {/* 3b. Requisitar Peças e Ferramentas */}
                <button
                    type="button"
                    onClick={() => {
                        setPartMachine(employee.assignedMachine || '');
                        setIsPartModalOpen(true);
                    }}
                    className="w-full px-3.5 py-3 flex items-center justify-between gap-3 bg-indigo-50/60 hover:bg-indigo-50 active:bg-indigo-100/70 transition text-left cursor-pointer"
                >
                    <div className="flex items-center gap-3 min-w-0">
                        <span className="w-9 h-9 rounded-xl bg-indigo-600 text-white flex items-center justify-center text-lg shrink-0 shadow-xs">
                            🔧
                        </span>
                        <div className="min-w-0">
                            <div className="font-black text-sm text-slate-900 truncate">Peças e Ferramentas</div>
                            <div className="text-[11px] text-indigo-800 font-semibold truncate">
                                Chaves, peças de máquina, eletrodos, insumos
                            </div>
                        </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white font-black text-[11px] uppercase shrink-0">
                        + Pedir
                    </span>
                </button>

                {/* 3. Meus Dados (Modal limpo em linhas) */}
                <button
                    type="button"
                    onClick={() => setIsMyDataModalOpen(true)}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 active:bg-slate-100 transition text-left cursor-pointer"
                >
                    <div className="flex items-center gap-3 min-w-0">
                        <span className="w-9 h-9 rounded-xl bg-blue-50 text-[#0F3F5C] flex items-center justify-center shrink-0">
                            <UserIcon className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                            <div className="font-bold text-sm text-slate-800 truncate">Meus Dados</div>
                            <div className="text-[11px] text-slate-400 truncate">Cadastro, admissão, setor e máquina</div>
                        </div>
                    </div>
                    <span className="text-lg font-black text-slate-300 shrink-0">›</span>
                </button>

                {/* 4. Minhas Avaliações (CHA Mensal + Feedbacks Pontuais — pulsa forte em vermelho quando houver novidade!) */}
                {(() => {
                    const unreadFeedbackCount = myDailyFeedbacks.filter(f => !f.acknowledgedAt).length;
                    const hasUnreadCha = monthlyChaEvals.some(ev => !ev.acknowledgedAt);
                    const hasUrgentEvalAlert = unreadFeedbackCount > 0 || hasUnreadCha;
                    return (
                        <button
                            type="button"
                            onClick={() => setIsChaModalOpen(true)}
                            className={`w-full px-3.5 py-3 flex items-center justify-between gap-3 transition text-left cursor-pointer ${
                                hasUrgentEvalAlert
                                    ? 'bg-red-50 hover:bg-red-100/80 ring-2 ring-inset ring-red-500 animate-pulse'
                                    : 'hover:bg-slate-50 active:bg-slate-100'
                            }`}
                        >
                            <div className="flex items-center gap-3 min-w-0">
                                <span className={`relative w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                                    hasUrgentEvalAlert
                                        ? 'bg-red-600 text-white shadow-md shadow-red-500/40'
                                        : 'bg-yellow-50 text-yellow-600'
                                }`}>
                                    {hasUrgentEvalAlert && (
                                        <span className="animate-ping absolute inline-flex h-full w-full rounded-xl bg-red-500 opacity-50" />
                                    )}
                                    <StarIcon className="h-5 w-5 relative z-10" />
                                </span>
                                <div className="min-w-0">
                                    <div className={`text-sm truncate ${hasUrgentEvalAlert ? 'font-black text-red-700' : 'font-bold text-slate-800'}`}>
                                        Minhas Avaliações (CHA)
                                    </div>
                                    <div className={`text-[11px] font-semibold truncate ${hasUrgentEvalAlert ? 'text-red-600 font-bold' : 'text-slate-500'}`}>
                                        {unreadFeedbackCount > 0
                                            ? `🔴 ${unreadFeedbackCount} novo(s) feedback(s) do gestor — Toque para ver!`
                                            : hasUnreadCha
                                                ? '🔴 Nova avaliação mensal disponível — Toque para ler!'
                                                : monthlyChaEvals.length > 0 ? (() => {
                                                    const latestCha = monthlyChaEvals[0];
                                                    const prevCha = monthlyChaEvals[1];
                                                    const diff = prevCha ? Number((latestCha.media - prevCha.media).toFixed(1)) : null;
                                                    return `${formatMonthShort(latestCha.month)}: ★ ${latestCha.media.toFixed(1)}/5${
                                                        diff !== null
                                                            ? diff > 0
                                                                ? ` • 📈 +${diff.toFixed(1)}`
                                                                : diff < 0
                                                                    ? ` • 📉 ${diff.toFixed(1)}`
                                                                    : ' • ➡️ Manteve'
                                                            : ''
                                                    }`;
                                                })() : latestEvalScore !== null
                                                    ? `Última nota: ${Number(latestEvalScore).toFixed(1)}`
                                                    : 'Evolução mensal • Conhecimento, Habilidade e Atitude'}
                                    </div>
                                </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                                {hasUrgentEvalAlert && (
                                    <span className="px-2.5 py-1 rounded-full bg-red-600 text-white text-[10px] font-black uppercase shadow-sm shadow-red-600/40">
                                        🔴 VER
                                    </span>
                                )}
                                <span className={`text-lg font-black ${hasUrgentEvalAlert ? 'text-red-500' : 'text-slate-300'}`}>›</span>
                            </div>
                        </button>
                    );
                })()}
            </div>

            {/* MINHAS MELHORIAS / 5S ENVIADAS (PONTOS NA ATITUDE) */}
            {myAttitudeActions.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-xs space-y-2">
                    <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                            🌟 Minhas Melhorias & 5S
                        </span>
                        {currentMonthBonus > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black">
                                +{currentMonthBonus.toFixed(1)} na Atitude (mês)
                            </span>
                        )}
                    </div>
                    <div className="space-y-1.5">
                        {myAttitudeActions.slice(0, 6).map(act => {
                            const cat = getCategoryMeta(act.category);
                            const dt = formatDateTimeBR(act.createdAt);
                            return (
                                <div
                                    key={act.id}
                                    className={`px-2.5 py-2 rounded-xl border text-xs space-y-1 ${
                                        act.status === 'aprovada'
                                            ? 'bg-emerald-50 border-emerald-200'
                                            : act.status === 'recusada'
                                                ? 'bg-rose-50/60 border-rose-200'
                                                : 'bg-sky-50/60 border-sky-200'
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className="font-black text-slate-800 truncate">
                                            {cat.emoji} {cat.label}
                                        </span>
                                        <span
                                            className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase shrink-0 ${
                                                act.status === 'aprovada'
                                                    ? 'bg-emerald-600 text-white'
                                                    : act.status === 'recusada'
                                                        ? 'bg-rose-500 text-white'
                                                        : 'bg-amber-500 text-white'
                                            }`}
                                        >
                                            {act.status === 'aprovada'
                                                ? `✅ +${act.bonusPoints.toFixed(1)} Atitude`
                                                : act.status === 'recusada'
                                                    ? 'Recusada'
                                                    : '⏳ Em análise'}
                                        </span>
                                    </div>
                                    <div className="text-[11px] text-slate-700 font-medium line-clamp-2">
                                        {act.description}
                                    </div>
                                    {act.managerFeedback && (
                                        <div className="text-[10px] font-bold text-emerald-800 bg-white/80 rounded-md px-2 py-1">
                                            💬 Gestor: {act.managerFeedback}
                                        </div>
                                    )}
                                    <div className="text-[10px] text-slate-400 font-semibold">
                                        Enviado em {dt.date} às {dt.time}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* MINHAS REQUISIÇÕES DE EPI E PEÇAS/FERRAMENTAS (EM LINHAS) */}
            {epiRequests.length > 0 && (
                <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-xs space-y-2">
                    <div className="flex items-center justify-between">
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                            📋 Minhas Requisições (EPI / Peças)
                        </span>
                        {pendingEpiCount > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-black">
                                {pendingEpiCount} pendente(s)
                            </span>
                        )}
                    </div>
                    <div className="space-y-1.5">
                        {epiRequests.slice(0, 10).map(req => {
                            const dt = formatDateTimeBR(req.requestedAt);
                            const isDelivered = req.status === 'entregue' || req.admStage === 'entregue';
                            const isSolicitado = !isDelivered && req.admStage === 'solicitado';
                            const isPending = !isDelivered && !isSolicitado;
                            const isPart = req.requestType === 'peca_ferramenta';
                            const delDt = req.deliveredAt ? formatDateTimeBR(req.deliveredAt) : null;
                            return (
                                <div
                                    key={req.id}
                                    className={`px-2.5 py-2 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                                        isDelivered
                                            ? 'bg-emerald-50 border-emerald-200'
                                            : isSolicitado
                                                ? 'bg-sky-50 border-sky-300'
                                                : isPart
                                                    ? 'bg-indigo-50/70 border-indigo-300'
                                                    : 'bg-amber-50 border-amber-300'
                                    }`}
                                >
                                    <div className="min-w-0">
                                        <div className="font-black text-slate-800 break-words">
                                            {isPart ? '🔧 ' : '🦺 '}
                                            {req.quantity}x {req.item} {req.size ? `(${req.size})` : ''}
                                            {req.priority === 'Urgente' && !isDelivered && (
                                                <span className="ml-1 px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-black">URGENTE</span>
                                            )}
                                        </div>
                                        <div className="text-[10px] text-slate-500 font-semibold">
                                            Pedido em {dt.date} às {dt.time}{req.machine ? ` • ${req.machine}` : ''}
                                            {isDelivered && delDt ? ` • Entregue ${delDt.date}` : ''}
                                            {isSolicitado ? ` • Enviado p/ ${req.admSentTo || (isPart ? 'Compras' : 'Téc. Segurança')}` : ''}
                                        </div>
                                    </div>
                                    <span
                                        className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase shrink-0 ${
                                            isDelivered
                                                ? 'bg-emerald-600 text-white'
                                                : isSolicitado
                                                    ? 'bg-sky-600 text-white'
                                                    : 'bg-amber-500 text-white animate-pulse'
                                        }`}
                                    >
                                        {isDelivered ? '✅ Entregue' : isSolicitado ? '📤 Solicitado' : '⏳ Aguardando'}
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* MODAL LIMPO EM LINHAS — MEUS DADOS (SEM ABAS EXTRAS, SEM CORTE) */}
            {isMyDataModalOpen && (
                <div
                    className="fixed inset-0 z-[150] bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
                    onClick={() => setIsMyDataModalOpen(false)}
                >
                    <div
                        className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="px-4 py-3.5 bg-[#0F3F5C] text-white flex items-center justify-between gap-2">
                            <div className="min-w-0">
                                <h3 className="text-base font-black uppercase !text-white">👤 Meus Dados</h3>
                                <p className="text-[11px] text-sky-200 truncate">Informações cadastrais</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsMyDataModalOpen(false)}
                                className="w-8 h-8 rounded-full bg-white/15 text-white font-black flex items-center justify-center shrink-0 cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        <div className="p-4 divide-y divide-slate-100 overflow-y-auto">
                            {[
                                { label: 'Nome', value: employee.name || '—' },
                                { label: 'Data de Nascimento', value: fmtDate(employee.birthDate) },
                                { label: 'Estado Civil', value: employee.maritalStatus || 'Não informado' },
                                {
                                    label: 'Filhos',
                                    value:
                                        employee.childrenCount !== undefined && employee.childrenCount !== null
                                            ? String(employee.childrenCount)
                                            : 'Não informado',
                                },
                                { label: 'Data de Admissão', value: fmtDate(employee.admissionDate) },
                                { label: 'Setor', value: employee.sector || 'Não informado' },
                                { label: 'Máquina Atribuída', value: employee.assignedMachine || 'Não atribuída' },
                            ].map(row => (
                                <div key={row.label} className="py-2.5 flex items-baseline justify-between gap-3 text-xs sm:text-sm">
                                    <span className="font-bold text-slate-500 shrink-0">{row.label}:</span>
                                    <span className="font-black text-slate-900 text-right break-words uppercase">
                                        {row.value}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* MODAL EVOLUÇÃO CHA — MINHAS AVALIAÇÕES */}
            {isChaModalOpen && (
                <EmployeeChaEvolutionModal
                    employee={employee}
                    evaluations={monthlyChaEvals}
                    dailyFeedbacks={myDailyFeedbacks}
                    engagement={myEngagement}
                    bestRecords={myBestRecords}
                    onAcknowledgeFeedback={async (id) => {
                        const updated = await acknowledgeDailyFeedback(id);
                        setMyDailyFeedbacks(updated.filter(x => x.employeeId === employee.id));
                    }}
                    onClose={() => setIsChaModalOpen(false)}
                    onAcknowledged={(updatedMine) => {
                        setMonthlyChaEvals(updatedMine);
                        setEpiSuccessMsg('✅ Leitura confirmada e resposta enviada ao gestor!');
                        setTimeout(() => setEpiSuccessMsg(''), 4000);
                    }}
                />
            )}

            {/* MODAL DE REGISTRO DE MELHORIA / LIMPEZA / 5S (PONTOS NA ATITUDE) */}
            {isAttitudeModalOpen && (
                <div
                    className="fixed inset-0 z-[155] bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
                    onClick={() => setIsAttitudeModalOpen(false)}
                >
                    <div
                        className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="px-4 py-3.5 bg-emerald-700 text-white flex items-center justify-between gap-2">
                            <div className="min-w-0">
                                <h3 className="text-base font-black uppercase !text-white">🌟 Melhoria / Limpeza / 5S</h3>
                                <p className="text-[11px] text-emerald-100 truncate">
                                    Vale pontos extras na Atitude da sua avaliação mensal!
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsAttitudeModalOpen(false)}
                                className="w-8 h-8 rounded-full bg-white/15 text-white font-black flex items-center justify-center shrink-0 cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleSubmitAttitudeAction} className="p-4 space-y-3.5 overflow-y-auto">
                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1.5">
                                    Tipo de Ação *
                                </label>
                                <div className="grid grid-cols-3 gap-1.5">
                                    {ATTITUDE_CATEGORIES.map(cat => {
                                        const active = attCategory === cat.id;
                                        return (
                                            <button
                                                key={cat.id}
                                                type="button"
                                                onClick={() => setAttCategory(cat.id)}
                                                className={`p-2 rounded-xl border-2 text-center transition cursor-pointer ${
                                                    active
                                                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                                                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                                }`}
                                            >
                                                <div className="text-lg leading-none">{cat.emoji}</div>
                                                <div className="text-[10px] font-black mt-1 truncate">{cat.label}</div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                    Conte o que você fez ou sugere melhorar *
                                </label>
                                <textarea
                                    required
                                    rows={3}
                                    value={attDescription}
                                    onChange={e => setAttDescription(e.target.value)}
                                    placeholder={getCategoryMeta(attCategory).hint}
                                    className="w-full p-3 text-sm border border-slate-300 rounded-xl outline-none focus:border-emerald-600"
                                />
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                    📷 Foto (Opcional — mostra seu capricho!)
                                </label>
                                <label className="flex items-center justify-center gap-2 w-full py-2.5 px-3 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-600 cursor-pointer">
                                    <span>{attPhotoFile ? `✅ ${attPhotoFile.name}` : 'Tirar foto ou escolher da galeria'}</span>
                                    <input
                                        type="file"
                                        accept="image/*"
                                        capture="environment"
                                        onChange={handleAttitudePhotoChange}
                                        className="hidden"
                                    />
                                </label>
                                {attPhotoPreview && (
                                    <div className="mt-2 relative w-24 h-24 rounded-xl overflow-hidden border border-slate-200">
                                        <img src={attPhotoPreview} alt="Prévia" className="w-full h-full object-cover" />
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setAttPhotoFile(null);
                                                setAttPhotoPreview('');
                                            }}
                                            className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-900/75 text-white text-[10px] font-black flex items-center justify-center"
                                        >
                                            ✕
                                        </button>
                                    </div>
                                )}
                            </div>

                            <button
                                type="submit"
                                disabled={submittingAttitude}
                                className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm uppercase tracking-wide shadow-md active:scale-95 transition disabled:opacity-50 cursor-pointer"
                            >
                                {submittingAttitude ? 'Enviando...' : '🌟 Enviar e Concorrer a Pontos'}
                            </button>
                        </form>
                    </div>
                </div>
            )}

            {/* MODAL DE REQUISIÇÃO DE PEÇAS E FERRAMENTAS */}
            {isPartModalOpen && (
                <div
                    className="fixed inset-0 z-[152] bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
                    onClick={() => setIsPartModalOpen(false)}
                >
                    <div
                        className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="px-4 py-3.5 bg-indigo-700 text-white flex items-center justify-between gap-2">
                            <div className="min-w-0">
                                <h3 className="text-base font-black uppercase !text-white">🔧 Peças e Ferramentas</h3>
                                <p className="text-[11px] text-indigo-100 truncate">
                                    Seu pedido fica registrado até ser atendido
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsPartModalOpen(false)}
                                className="w-8 h-8 rounded-full bg-white/15 text-white font-black flex items-center justify-center shrink-0 cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleSubmitPartRequest} className="p-4 space-y-3.5 overflow-y-auto">
                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1.5">
                                    Tipo *
                                </label>
                                <div className="grid grid-cols-3 gap-1.5">
                                    {PARTS_TOOLS_CATALOG.map(cat => {
                                        const active = selectedPartCatId === cat.id;
                                        return (
                                            <button
                                                key={cat.id}
                                                type="button"
                                                onClick={() => setSelectedPartCatId(cat.id)}
                                                className={`p-2 rounded-xl border-2 text-center transition cursor-pointer ${
                                                    active
                                                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                                                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                                }`}
                                            >
                                                <div className="text-lg leading-none">{cat.emoji}</div>
                                                <div className="text-[10px] font-black mt-1 truncate">{cat.label}</div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                    Qual peça ou ferramenta? *
                                </label>
                                <input
                                    type="text"
                                    required
                                    value={partItemName}
                                    onChange={e => setPartItemName(e.target.value)}
                                    placeholder="Ex: Chave Allen 6mm, Rolamento K7, Eletrodo..."
                                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-bold outline-none focus:border-indigo-600"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                        Quantidade
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={100}
                                        value={partQty}
                                        onChange={e => setPartQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-black text-center outline-none focus:border-indigo-600"
                                    />
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                        Urgência
                                    </label>
                                    <div className="grid grid-cols-2 gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => setPartPriority('Normal')}
                                            className={`py-2 rounded-xl text-xs font-black border cursor-pointer ${
                                                partPriority === 'Normal'
                                                    ? 'bg-[#0F3F5C] text-white border-[#0F3F5C]'
                                                    : 'bg-slate-50 text-slate-600 border-slate-200'
                                            }`}
                                        >
                                            Normal
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => setPartPriority('Urgente')}
                                            className={`py-2 rounded-xl text-xs font-black border cursor-pointer ${
                                                partPriority === 'Urgente'
                                                    ? 'bg-rose-600 text-white border-rose-600'
                                                    : 'bg-slate-50 text-slate-600 border-slate-200'
                                            }`}
                                        >
                                            🚨 Urgente
                                        </button>
                                    </div>
                                </div>
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                    Máquina / Local
                                </label>
                                <input
                                    type="text"
                                    value={partMachine}
                                    onChange={e => setPartMachine(e.target.value)}
                                    placeholder="Ex: Trefila 1, Treliça 2, Malha..."
                                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-bold outline-none focus:border-indigo-600"
                                />
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                    Observação (Opcional)
                                </label>
                                <input
                                    type="text"
                                    value={partNotes}
                                    onChange={e => setPartNotes(e.target.value)}
                                    placeholder="Ex: Quebrou durante o turno, precisa trocar..."
                                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl outline-none focus:border-indigo-600"
                                />
                            </div>

                            <button
                                type="submit"
                                disabled={submittingPart}
                                className="w-full py-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-black text-sm uppercase tracking-wide shadow-md active:scale-95 transition disabled:opacity-50 cursor-pointer"
                            >
                                {submittingPart ? 'Enviando...' : '✅ Enviar Pedido de Peça / Ferramenta'}
                            </button>
                        </form>
                    </div>
                </div>
            )}

            {/* MODAL DE REQUISIÇÃO DE EPI */}
            {isEpiModalOpen && (
                <div
                    className="fixed inset-0 z-[150] bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
                    onClick={() => setIsEpiModalOpen(false)}
                >
                    <div
                        className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="px-5 py-4 bg-[#0F3F5C] text-white flex items-center justify-between">
                            <div>
                                <h3 className="text-base font-black uppercase">🦺 Requisitar EPI</h3>
                                <p className="text-[11px] text-sky-200">Seu pedido fica salvo até a entrega</p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setIsEpiModalOpen(false)}
                                className="w-8 h-8 rounded-full bg-white/15 text-white font-black flex items-center justify-center"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleSubmitEpi} className="p-4 space-y-4 overflow-y-auto">
                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1.5">
                                    Escolha o EPI *
                                </label>
                                <div className="grid grid-cols-3 gap-2">
                                    {EPI_CATALOG.map(ep => {
                                        const active = selectedEpiId === ep.id;
                                        return (
                                            <button
                                                key={ep.id}
                                                type="button"
                                                onClick={() => setSelectedEpiId(ep.id)}
                                                className={`p-2.5 rounded-xl border-2 text-center transition cursor-pointer ${
                                                    active
                                                        ? 'bg-[#0F3F5C] text-white border-[#0F3F5C] shadow-md'
                                                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                                                }`}
                                            >
                                                <div className="text-xl leading-none">{ep.emoji}</div>
                                                <div className="text-[11px] font-black mt-1 truncate">{ep.label}</div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            {selectedEpiId === 'outro' && (
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                        Qual EPI? *
                                    </label>
                                    <input
                                        type="text"
                                        required
                                        value={customEpiName}
                                        onChange={e => setCustomEpiName(e.target.value)}
                                        placeholder="Ex: Protetor auricular, Bota..."
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-bold outline-none focus:border-[#0F3F5C]"
                                    />
                                </div>
                            )}

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                        Quantidade
                                    </label>
                                    <input
                                        type="number"
                                        min={1}
                                        max={10}
                                        value={epiQty}
                                        onChange={e => setEpiQty(Math.max(1, parseInt(e.target.value, 10) || 1))}
                                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-black text-center outline-none focus:border-[#0F3F5C]"
                                    />
                                </div>
                                {selectedCatalog.hasSize && (
                                    <div>
                                        <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                            Tamanho
                                        </label>
                                        <input
                                            type="text"
                                            value={epiSize}
                                            onChange={e => setEpiSize(e.target.value)}
                                            placeholder={selectedCatalog.sizePlaceholder || 'Ex: M, G'}
                                            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl font-bold text-center outline-none focus:border-[#0F3F5C]"
                                        />
                                    </div>
                                )}
                            </div>

                            <div>
                                <label className="block text-[10px] font-black uppercase text-slate-500 mb-1">
                                    Observação (Opcional)
                                </label>
                                <input
                                    type="text"
                                    value={epiNotes}
                                    onChange={e => setEpiNotes(e.target.value)}
                                    placeholder="Ex: Rasgou, desgastado, troca..."
                                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl outline-none focus:border-[#0F3F5C]"
                                />
                            </div>

                            <button
                                type="submit"
                                disabled={submittingEpi}
                                className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-sm uppercase tracking-wide shadow-md active:scale-95 transition disabled:opacity-50"
                            >
                                {submittingEpi ? 'Enviando...' : '✅ Enviar Requisição de EPI'}
                            </button>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

const PeopleManagement: React.FC<PeopleManagementProps> = ({ setPage, currentUser }) => {
    const [employees, setEmployees] = useState<Employee[]>([]);
    const [evaluations, setEvaluations] = useState<Evaluation[]>([]);
    const [absences, setAbsences] = useState<EmployeeAbsence[]>([]);
    const [vacations, setVacations] = useState<EmployeeVacation[]>([]);
    const [selectedEmployee, setSelectedEmployee] = useState<{ emp: Employee, tab?: any } | null>(null);
    const [viewMode, setViewMode] = useState<'dashboard' | 'cards' | 'orgChart' | 'cha' | 'messages'>(() => {
        try {
            const target = sessionStorage.getItem('msm_people_open_tab');
            if (target === 'cha') {
                sessionStorage.removeItem('msm_people_open_tab');
                return 'cha';
            }
        } catch {
            // ignore
        }
        return 'dashboard';
    });
    const [orgUnits, setOrgUnits] = useState<OrgUnit[]>([]);
    const [orgPositions, setOrgPositions] = useState<OrgPosition[]>([]);

    // Employee Form State (Simplified for direct creation)
    const [newEmployeeName, setNewEmployeeName] = useState('');

    const isRestrictedUser = useMemo(() => currentUser?.role === 'user' && !!currentUser?.employeeId, [currentUser]);

    const loadData = async () => {
        let emp = await fetchTable<Employee>('employees');
        let evals = await fetchTable<Evaluation>('evaluations');
        let abs = await fetchTable<EmployeeAbsence>('employee_absences');
        let vacs = await fetchTable<EmployeeVacation>('employee_vacations');

        if (isRestrictedUser) {
            emp = emp.filter(e => e.id === currentUser!.employeeId);
            evals = evals.filter(ev => ev.employeeId === currentUser!.employeeId);
            abs = abs.filter(a => a.employeeId === currentUser!.employeeId);
            vacs = vacs.filter(v => v.employeeId === currentUser!.employeeId);
        }

        const units = await fetchTable<OrgUnit>('org_units');
        const pos = await fetchTable<OrgPosition>('org_positions');

        setEmployees(emp);
        setEvaluations(evals);
        setAbsences(abs);
        setVacations(vacs);
        setOrgUnits(units);
        setOrgPositions(pos);
    };

    useEffect(() => {
        loadData();
        if (isRestrictedUser) {
            setViewMode('cards'); // We will override the render content for restricted user anyway
        }
    }, [isRestrictedUser]);

    // New Flow: Create Placeholder -> Open Detail Modal
    const handleCreateAndEdit = async (name: string, positionId?: string, sector?: string) => {
        if (!name) return;
        try {
            // Auto-fill Job Title from Position Name if linked via OrgChart
            let autoJobTitle = '';
            if (positionId) {
                try {
                    const connectedPosList = await fetchByColumn<OrgPosition>('org_positions', 'id', positionId);
                    if (connectedPosList && connectedPosList.length > 0) {
                        autoJobTitle = connectedPosList[0].title;
                    }
                } catch (e) { console.error('Error fetching position for auto-fill', e); }
            }

            const newEmpPayload: Partial<Employee> = {
                name: name,
                sector: sector || 'Não Definido',
                shift: '-', // Placeholder to satisfy DB NOT NULL constraint
                active: true,
                orgPositionId: positionId || undefined,
                jobTitle: autoJobTitle, // Auto-sync Job Title
                phone: '',
                // Dates MUST be omitted or null, not empty strings
                // admissionDate: undefined,
                // birthDate: undefined
            };

            const newEmp = await insertItem<Employee>('employees', newEmpPayload as Employee);

            await loadData();
            setSelectedEmployee({ emp: newEmp });

        } catch (error) {
            console.error(error);
            alert('Erro ao criar registro inicial. Verifique o console.');
        }
    };

    const promptAndCreateEmployee = (posId?: string, sector?: string) => {
        const name = prompt("Nome do Novo Funcionário:");
        if (name) {
            handleCreateAndEdit(name, posId, sector);
        }
    };

    // ... delete function remains ...
    const handleDeleteEmployee = async (id: string) => {
        if (!confirm('Tem certeza que deseja excluir este funcionário? Essa ação não pode ser desfeita.')) return;
        try {
            await deleteItem('employees', id);
            alert('Funcionário excluído.');
            setSelectedEmployee(null);
            loadData();
        } catch (error) {
            alert('Erro ao excluir.');
        }
    };

    return (
        <div className="min-h-screen bg-slate-50 p-4 sm:p-6 md:p-8">
            {selectedEmployee && (
                <EmployeeDetailModal
                    employee={selectedEmployee.emp}
                    employees={employees}
                    currentUser={currentUser}
                    onClose={() => setSelectedEmployee(null)}
                    onSave={loadData}
                    onDelete={() => handleDeleteEmployee(selectedEmployee.emp.id)}
                    readOnly={isRestrictedUser}
                    initialTab={selectedEmployee.tab}
                />
            )}

            {/* Simple Add Modal removed, replaced by direct prompt logic */}

            <header className="no-print flex flex-col md:flex-row md:items-center justify-between mb-8 gap-4 pt-4">
                <div className="flex items-center justify-between md:justify-start w-full md:w-auto">
                    <div className="flex items-center">
                        <div>
                            <h1 className="text-2xl md:text-3xl font-bold text-slate-800">Gestão de Pessoas</h1>
                            <p className="text-sm md:text-base text-slate-500">Prontuário Digital</p>
                        </div>
                    </div>
                    {/* Mobile Only Add Button */}
                    {!isRestrictedUser && (
                        <button onClick={() => promptAndCreateEmployee()} className="md:hidden bg-[#0F3F5C] text-white p-2 rounded-lg shadow-lg">
                            <PlusIcon className="h-6 w-6" />
                        </button>
                    )}
                </div>

                {!isRestrictedUser && (
                    <div className="flex flex-col sm:flex-row gap-2 w-full md:w-auto">
                        <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-slate-200 shadow-sm overflow-x-auto w-full md:w-auto">
                            <button
                                onClick={() => setViewMode('dashboard')}
                                className={`flex-1 md:flex-none px-4 py-2 rounded-md font-medium text-sm transition whitespace-nowrap ${viewMode === 'dashboard' ? 'bg-slate-100 text-[#0F3F5C] font-bold' : 'text-slate-500 hover:text-slate-700'}`}
                            >
                                Dashboard
                            </button>
                            <button
                                onClick={() => setViewMode('cards')}
                                className={`flex-1 md:flex-none px-4 py-2 rounded-md font-medium text-sm transition whitespace-nowrap ${viewMode === 'cards' ? 'bg-slate-100 text-[#0F3F5C] font-bold' : 'text-slate-500 hover:text-slate-700'}`}
                            >
                                Lista
                            </button>
                            <button
                                onClick={() => setViewMode('orgChart')}
                                className={`flex-1 md:flex-none px-4 py-2 rounded-md font-medium text-sm transition whitespace-nowrap ${viewMode === 'orgChart' ? 'bg-slate-100 text-[#0F3F5C] font-bold' : 'text-slate-500 hover:text-slate-700'}`}
                            >
                                Organograma
                            </button>
                            <button
                                onClick={() => setViewMode('cha')}
                                className={`flex-1 md:flex-none px-4 py-2 rounded-md font-medium text-sm transition whitespace-nowrap ${viewMode === 'cha' ? 'bg-amber-100 text-amber-900 font-bold' : 'text-slate-500 hover:text-slate-700'}`}
                            >
                                ⭐ Avaliação CHA
                            </button>
                            <button
                                onClick={() => setViewMode('messages')}
                                className={`flex-1 md:flex-none px-4 py-2 rounded-md font-medium text-sm transition whitespace-nowrap ${viewMode === 'messages' ? 'bg-sky-100 text-[#0F3F5C] font-bold' : 'text-slate-500 hover:text-slate-700'}`}
                            >
                                💬 Mensagens & Avisos
                            </button>
                        </div>

                        <button onClick={() => promptAndCreateEmployee()} className="hidden md:flex bg-[#0F3F5C] text-white px-4 py-2 rounded-lg font-bold hover:bg-[#0A2A3D] transition items-center gap-2 whitespace-nowrap">
                            <PlusIcon className="h-5 w-5" />
                            Novo Funcionário
                        </button>
                    </div>
                )}
            </header>

            {viewMode === 'cards' ? (
                <>
                    {/* Employee Dashboard for Restricted Users */}
                    {isRestrictedUser && employees.length > 0 ? (
                        <EmployeeSelfDashboard
                            employee={employees[0]}
                            absences={absences}
                            vacations={vacations}
                            evaluations={evaluations}
                            onOpenModal={(tab) => setSelectedEmployee({ emp: employees[0], tab })}
                        />
                    ) : (
                        <div className="space-y-12">
                            {(Object.entries(
                                employees.reduce((acc, emp) => {
                                    const sector = emp.sector || 'Geral / Outros';
                                    if (!acc[sector]) acc[sector] = [];
                                    acc[sector].push(emp);
                                    return acc;
                                }, {} as Record<string, Employee[]>)
                            ) as [string, Employee[]][]).sort(([a], [b]) => a.localeCompare(b)).map(([sector, sectorEmps]) => (
                                <div key={sector}>
                                    <div className="flex items-center justify-between mb-4 border-b border-slate-200 pb-2">
                                        <div className="flex items-center gap-2">
                                            <div className="h-8 w-1 bg-[#0F3F5C] rounded-full"></div>
                                            <h2 className="text-xl font-extrabold text-[#0F3F5C] uppercase tracking-wider">{sector}</h2>
                                            <span className="bg-slate-200 text-slate-600 px-2 py-0.5 rounded-full text-xs font-bold">{sectorEmps.length}</span>
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                                        {sectorEmps.map(emp => (
                                            <EmployeeCard
                                                key={emp.id}
                                                employee={emp}
                                                evaluations={evaluations}
                                                onSelect={() => setSelectedEmployee({ emp })}
                                                onDelete={() => handleDeleteEmployee(emp.id)}
                                            />
                                        ))}
                                    </div>
                                </div>
                            ))}
                            {employees.length === 0 && (
                                <div className="col-span-full text-center py-20 bg-white rounded-2xl border-2 border-dashed border-slate-200">
                                    <UserGroupIcon className="h-12 w-12 text-slate-200 mx-auto mb-4" />
                                    <p className="text-slate-500 font-medium">Nenhum funcionário cadastrado. Adicione o primeiro!</p>
                                </div>
                            )}
                        </div>
                    )}
                </>
            ) : viewMode === 'orgChart' ? (
                <OrgChart
                    employees={employees}
                    units={orgUnits}
                    positions={orgPositions}
                    evaluations={evaluations}
                    reloadData={loadData}
                    triggerAddEmployee={promptAndCreateEmployee}
                    triggerEditEmployee={(emp) => setSelectedEmployee({ emp })}
                />
            ) : viewMode === 'cha' ? (
                <MonthlyChaManager
                    employees={employees}
                    currentUser={currentUser}
                />
            ) : viewMode === 'messages' ? (
                <MotivationMessagesConfig
                    employees={employees}
                    currentUser={currentUser}
                />
            ) : (
                <DashboardRH
                    employees={employees}
                    absences={absences}
                    vacations={vacations}
                    onSelectEmployee={(emp, tab) => setSelectedEmployee({ emp, tab })}
                    onReloadData={loadData}
                />
            )}
            {selectedEmployee && (
                <EmployeeDetailModal
                    employee={selectedEmployee.emp}
                    employees={employees}
                    currentUser={currentUser}
                    onClose={() => setSelectedEmployee(null)}
                    onSave={loadData}
                    onDelete={() => handleDeleteEmployee(selectedEmployee.emp.id)}
                    readOnly={isRestrictedUser}
                    initialTab={selectedEmployee.tab}
                    orgUnits={orgUnits}
                    orgPositions={orgPositions}
                />
            )}
        </div>
    );
};

export default PeopleManagement;
