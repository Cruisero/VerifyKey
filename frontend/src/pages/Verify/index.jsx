import { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useLang } from '../../stores/LanguageContext';
import { useAuth } from '../../stores/AuthContext';
import { copyToClipboard, formatDisplayUrl } from '../../utils/clipboard';
import ConfettiBurst from './ConfettiBurst';
import QueueDetails from '../../components/QueueDetails';
import { isQueuedJob, canCancelPixelJob, queueFields, isG3m } from '../../utils/jobStatus';
import './Verify.css';

// API base URL
const API_BASE = import.meta.env.VITE_API_URL || '';

// Gemini / Google One Student SheerID Portal URL
const GEMINI_STUDENT_PORTAL_URL = 'https://one.google.com/ai-student?plans=1%2C2&icid=advmktgsite&utm_source=gemini&utm_medium=web&utm_campaign=gemini_students_landing_page&_gl=1*172ds2l*_gcl_aw*R0NMLjE3ODc4ODY0NTkuQ2p3S0NBand3TF9VQmhBakVpd0FFaHVUNUVtVXNpVzA0Ml9OamdDZ0pZTWRQT29EVmlwNzRPWTUyemFRbkFSOG9hSWRRN0pqOFhMU1FCb0M5eGtRQXZEX0J3RQ..*_gcl_dc*R0NMLjE3ODc4ODY0NTkuQ2p3S0NBand3TF9VQmhBakVpd0FFaHVUNUVtVXNpVzA0Ml9OamdDZ0pZTWRQT29EVmlwNzRPWTUyemFRbkFSOG9hSWRRN0pqOFhMU1FCb0M5eGtRQXZEX0J3RQ..*_gcl_au*MTYzNTI5NTQ2Ny4xNzg3ODg2Mzgw*_ga*MTY0MjI2Njg2Ny4xNzg3ODg2NDU5*_ga_WC57KJ50ZZ*czE3ODkyMTk2NDAkbzIkZzAkdDE3ODkyMTk2NDAkajYwJGwwJGgw&g1_landing_page=75';

// Card binding tutorial URL (Feishu)
const BIND_CARD_TUTORIAL_URL = 'https://ocnklud9ghxt.feishu.cn/wiki/Btahw4E4AiXWjOkMTIacoD2Zn7o?from=from_copylink';

const normalizeGmailEmail = (email) => {
    const trimmed = (email || '').trim();
    const atIndex = trimmed.lastIndexOf('@');
    if (atIndex <= 0) return trimmed;

    const localPart = trimmed.slice(0, atIndex);
    const domain = trimmed.slice(atIndex + 1).toLowerCase();
    if (domain !== 'gmail.com') return trimmed;

    return `${localPart.replace(/\./g, '')}@${domain}`;
};

const pixelPollMs = source => source === 'pixel_g3m' ? 10000 : source === 'pixel_three_month' ? 5000 : 3000;

export default function Verify() {
    const { user, getToken, refreshUser } = useAuth();
    const navigate = useNavigate();

    // Verify tier: 'standard' (UPixel 2pt) | 'pro' (2pt) | 'jio' (2pt) | 'threeMonth' (2.5pt) | 'sheerid'
    const [verifyTier, setVerifyTier] = useState(() => {
        try {
            const cached = localStorage.getItem('onepass_service_status');
            if (cached) {
                const s = JSON.parse(cached);
                if (s?.upixel?.standardAvailable === false) {
                    if (s?.upixel?.advancedAvailable !== false && s?.kpixel?.available !== false) return 'pro';
                    if (s?.upixel?.jioAvailable !== false) return 'jio';
                    if (s?.upixel?.threeMonthAvailable !== false) return 'threeMonth';
                    if (s?.upixel?.g3mAvailable !== false) return 'g3m';
                    if (s?.upixel?.sheeridAvailable !== false) return 'sheerid';
                }
            }
        } catch {}
        return 'standard';
    });

    // Top-level service tab: 'pixel' | 'gpt'
    const [serviceTab, setServiceTab] = useState('pixel');
    const [showGuide, setShowGuide] = useState(false);

    // GPT Recharge wizard state
    const [gptStep, setGptStep] = useState(1);
    const [gptCdk, setGptCdk] = useState('');
    const [gptCardKey, setGptCardKey] = useState('');
    const [gptKeyId, setGptKeyId] = useState(null);
    const [gptLoading, setGptLoading] = useState(false);
    const [gptError, setGptError] = useState('');
    const [gptSession, setGptSession] = useState('');
    const [gptEmail, setGptEmail] = useState('');
    const [gptMode, setGptMode] = useState('plus');
    const [gptInviteEmail, setGptInviteEmail] = useState('');
    const [gptSessionError, setGptSessionError] = useState(false);
    const [gptRecharging, setGptRecharging] = useState(false);
    const [gptSuccess, setGptSuccess] = useState(false);
    const [gptResultMsg, setGptResultMsg] = useState('');
    const [gptChannel, setGptChannel] = useState('sbs');
    const [gptWaitMsg, setGptWaitMsg] = useState('');
    const gptRechargingRef = useRef(false);

    // Submission mode: 'single' | 'batch'
    const [submitMode, setSubmitMode] = useState('single');

    // Single mode fields
    const [singleEmail, setSingleEmail] = useState('');
    const [singlePassword, setSinglePassword] = useState('');
    const [singleTotp, setSingleTotp] = useState('');
    const [singleSheerIdUrl, setSingleSheerIdUrl] = useState('');
    const [emailError, setEmailError] = useState('');
    const [totpError, setTotpError] = useState('');

    // Batch mode field
    const [batchInput, setBatchInput] = useState('');

    // Common state
    const [verifyStatus, setVerifyStatus] = useState('ready');
    const [results, setResults] = useState([]);
    const [statusData, setStatusData] = useState([]);
    const [showLiveStatus, setShowLiveStatus] = useState(false);
    const liveStatusEnabled = useRef(false);
    const [showHistory, setShowHistory] = useState(false);
    const [historyData, setHistoryData] = useState([]);
    const [showGptHistory, setShowGptHistory] = useState(false);
    const [gptHistoryData, setGptHistoryData] = useState([]);
    const [hoveredItem, setHoveredItem] = useState(null);
    const [copiedUrl, setCopiedUrl] = useState(null);

    // Confetti celebration trigger
    const [confettiTrigger, setConfettiTrigger] = useState(0);
    const [confettiOrigin, setConfettiOrigin] = useState(null);
    const seenSuccessIdsRef = useRef(new Set());
    const resultItemRefs = useRef({});

    // Tips inline state (loaded from config)
    const [tips, setTips] = useState(null);
    const [dismissedTip, setDismissedTip] = useState(() => {
        try { return sessionStorage.getItem('onepass-dismissed-tip'); }
        catch { return null; }
    });
    const tipsContent = tips?.content?.trim() || '';
    const showTips = tips?.enabled !== false && !!tipsContent && dismissedTip !== tipsContent;
    const dismissTips = () => {
        setDismissedTip(tipsContent);
        try { sessionStorage.setItem('onepass-dismissed-tip', tipsContent); } catch {}
    };

    // Feature flags (loaded from config)
    const [showSubscriptionTool, setShowSubscriptionTool] = useState(false);
    const [showGptRechargeTab, setShowGptRechargeTab] = useState(false);
    const [geminiTutorialMode, setGeminiTutorialMode] = useState('sheerid');

    // CDK redeem state
    const [cdkCode, setCdkCode] = useState('');
    const [showCdkInput, setShowCdkInput] = useState(false);
    const [cdkChecking, setCdkChecking] = useState(false);
    const [cdkRedeemMsg, setCdkRedeemMsg] = useState('');
    const [cdkRedeemStatus, setCdkRedeemStatus] = useState('');
    // Service maintenance status (cached in localStorage to eliminate render delay on page refresh)
    const [serviceStatus, setServiceStatus] = useState(() => {
        try {
            const cached = localStorage.getItem('onepass_service_status');
            return cached ? JSON.parse(cached) : null;
        } catch {
            return null;
        }
    });

    const threeMonthCost = serviceStatus?.upixel?.threeMonthCost ?? 2.5;
    const g3mCost = serviceStatus?.upixel?.g3mCost ?? 3.5;
    const tierCost = verifyTier === 'sheerid'
        ? (serviceStatus?.upixel?.sheeridCost || 3)
        : verifyTier === 'g3m' ? g3mCost
        : verifyTier === 'threeMonth'
            ? threeMonthCost
            : 2;

    const isStdHidden = !!(serviceStatus?.upixel?.standardHidden || serviceStatus?.hidden?.gemini_normal || serviceStatus?.manual?.gemini_normal === 'hidden');
    const isProHidden = !!(serviceStatus?.upixel?.advancedHidden || serviceStatus?.hidden?.gemini_advanced || serviceStatus?.manual?.gemini_advanced === 'hidden');
    const isJioHidden = !!(serviceStatus?.upixel?.jioHidden || serviceStatus?.hidden?.gemini_jio || serviceStatus?.manual?.gemini_jio === 'hidden');
    const isThreeMonthHidden = !!(serviceStatus?.upixel?.threeMonthHidden || serviceStatus?.hidden?.gemini_three_month || serviceStatus?.manual?.gemini_three_month === 'hidden');
    const isG3mHidden = !!(serviceStatus?.upixel?.g3mHidden || serviceStatus?.hidden?.gemini_g3m || serviceStatus?.manual?.gemini_g3m === 'hidden');
    const isSheerIdHidden = !!(serviceStatus?.upixel?.sheeridHidden || serviceStatus?.hidden?.gemini_sheerid || serviceStatus?.manual?.gemini_sheerid === 'hidden');
    const isGptHidden = !!(serviceStatus?.gpt?.hidden || serviceStatus?.hidden?.gpt_plus || serviceStatus?.manual?.gpt_plus === 'hidden');
    const isGptTeamHidden = !!(serviceStatus?.gpt_team?.hidden || serviceStatus?.hidden?.gpt_team || serviceStatus?.manual?.gpt_team === 'hidden');

    const isStandardInMaint = !isStdHidden && serviceStatus?.upixel?.standardAvailable === false;
    const isProInMaint = !isProHidden && (serviceStatus?.upixel?.advancedAvailable === false || serviceStatus?.kpixel?.available === false);
    const isJioInMaint = !isJioHidden && serviceStatus?.upixel?.jioAvailable === false;
    const isThreeMonthInMaint = !isThreeMonthHidden && serviceStatus?.upixel?.threeMonthAvailable === false;
    const isG3mInMaint = !isG3mHidden && serviceStatus?.upixel?.g3mAvailable === false;
    const isSheerIdInMaint = !isSheerIdHidden && serviceStatus?.upixel?.sheeridAvailable === false;
    const [statusCheck, setStatusCheck] = useState('checking');
    const hasAvailableService = (!isStdHidden && !isStandardInMaint) ||
        (!isProHidden && !isProInMaint) ||
        (!isJioHidden && !isJioInMaint) ||
        (!isThreeMonthHidden && !isThreeMonthInMaint) ||
        (!isG3mHidden && !isG3mInMaint) ||
        (!isSheerIdHidden && !isSheerIdInMaint);
    const serviceHealth = statusCheck === 'ready'
        ? (hasAvailableService ? 'operational' : 'maintenance')
        : statusCheck;

    const isCurrentTierInMaint = (verifyTier === 'standard' && isStandardInMaint) ||
                                (verifyTier === 'pro' && isProInMaint) ||
                                (verifyTier === 'jio' && isJioInMaint) ||
                                (verifyTier === 'threeMonth' && isThreeMonthInMaint) ||
                                (verifyTier === 'g3m' && isG3mInMaint) ||
                                (verifyTier === 'sheerid' && isSheerIdInMaint);
    const isCurrentTierHidden = (verifyTier === 'standard' && isStdHidden) ||
                                (verifyTier === 'pro' && isProHidden) ||
                                (verifyTier === 'jio' && isJioHidden) ||
                                (verifyTier === 'threeMonth' && isThreeMonthHidden) ||
                                (verifyTier === 'g3m' && isG3mHidden) ||
                                (verifyTier === 'sheerid' && isSheerIdHidden);

    // Tutorial visibility: only show tutorials for non-delisted (normal or maintenance) services
    const hasVisibleSheerId = !isSheerIdHidden;
    const hasVisibleThreeMonth = !isThreeMonthHidden || !isG3mHidden;
    const hasVisiblePixelGroup = !isStdHidden || !isProHidden || !isJioHidden;
    const availableTutorialModes = [
        ...(hasVisibleSheerId ? ['sheerid'] : []),
        ...(hasVisibleThreeMonth ? ['threeMonth'] : []),
        ...(hasVisiblePixelGroup ? ['pixel'] : []),
    ];
    const effectiveTutorialMode = availableTutorialModes.includes(geminiTutorialMode)
        ? geminiTutorialMode
        : (availableTutorialModes[0] || null);
    const canSwitchTutorialMode = availableTutorialModes.length > 1;

    // Polling refs
    const pollingRefs = useRef({});
    const standardRouteRef = useRef(null);
    const userSseRef = useRef(null);

    // Cancel job state
    const [cancellingJobs, setCancellingJobs] = useState(new Set());
    const [cancelConfirmData, setCancelConfirmData] = useState(null); // { jobId, resultId, email }

    // Visual progress interpolation: smoothly creep between discrete stages
    const stageSnapshotRef = useRef({}); // { [resultId]: { stage, ts, fromPct } }
    const [visualProgress, setVisualProgress] = useState({}); // { [resultId]: displayPct }

    // Tick visual progress every second for processing items
    useEffect(() => {
        const ticker = setInterval(() => {
            setVisualProgress(prev => {
                const next = { ...prev };
                let changed = false;
                for (const r of results) {
                    if (isQueuedJob(r)) {
                        delete stageSnapshotRef.current[r.id];
                        if (next[r.id] !== undefined) {
                            delete next[r.id];
                            changed = true;
                        }
                        continue;
                    }
                    if (r.status !== 'processing' || !r.totalStages || r.totalStages <= 0) {
                        if (next[r.id] !== undefined) {
                            // Save last display pct so animation can resume from here if conditions recover
                            const snap = stageSnapshotRef.current[r.id];
                            if (snap) stageSnapshotRef.current[r.id] = { ...snap, savedDisplayPct: next[r.id] };
                            delete next[r.id]; changed = true;
                        }
                        continue;
                    }
                    const snap = stageSnapshotRef.current[r.id];
                    if (!snap) {
                        stageSnapshotRef.current[r.id] = { stage: r.stage, ts: Date.now(), startTs: Date.now(), fromPct: 0 };
                        next[r.id] = 0;
                        changed = true;
                        continue;
                    }
                    // If stage changed, record current display pct as starting point for smooth transition
                    if (snap.stage !== r.stage) {
                        stageSnapshotRef.current[r.id] = {
                            stage: r.stage,
                            ts: Date.now(),
                            startTs: snap.startTs || snap.ts || Date.now(),
                            fromPct: next[r.id] ?? snap.savedDisplayPct ?? 0,
                        };
                    }
                    const currentSnap = stageSnapshotRef.current[r.id];
                    const isJio = r.tier === 'jio' || r.via === 'pixel_jio' || r.source === 'pixel_jio' ||
                                  r.tier === 'g3m' || r.via === 'pixel_g3m' || r.source === 'pixel_g3m' ||
                                  r.tier === 'threeMonth' || r.via === 'pixel_three_month' || r.source === 'pixel_three_month';

                    if (isJio) {
                        // 极速订阅全流程约 55-65 秒
                        const totalElapsed = (Date.now() - (currentSnap.startTs || currentSnap.ts)) / 1000;
                        let displayPct = 0;
                        if (totalElapsed <= 55) {
                            // 0 ~ 55s: 平滑递增至 88%
                            const ratio = totalElapsed / 55;
                            const curve = ratio * (2 - ratio); // quadratic ease-out
                            displayPct = Math.min(Math.round(curve * 88), 88);
                        } else {
                            // 55s+: 持续稳步向前推进至 96%，绝不停止或卡死
                            const extraRatio = Math.min((totalElapsed - 55) / 35, 1);
                            displayPct = Math.min(Math.round(88 + extraRatio * 8), 96);
                        }
                        displayPct = Math.max(displayPct, next[r.id] || 0);
                        if (next[r.id] !== displayPct) { next[r.id] = displayPct; changed = true; }
                        continue;
                    }

                    const targetPct = (r.stage / r.totalStages) * 100;
                    const nextStagePct = Math.min(((r.stage + 1) / r.totalStages) * 100, 99);
                    const elapsed = (Date.now() - currentSnap.ts) / 1000;

                    const isStandard = r.tier === 'standard' || r.via === 'pixel' || r.source === 'pixel';
                    // Pixel验证约 90-110 秒 (每阶段约 18 秒)
                    // 高级验证约 210 秒 (每阶段约 35 秒)
                    const avgStageTime = isStandard ? 18 : 35;
                    const progress = Math.min(elapsed / avgStageTime, 1);
                    // Ease-out: fast start, slow finish
                    const eased = 1 - Math.pow(1 - progress, 2);

                    // Phase 1: smoothly transition from fromPct to targetPct (catch-up)
                    // Phase 2: then creep from targetPct toward nextStagePct
                    const catchUpDuration = isStandard ? 6 : 12;
                    if (elapsed < catchUpDuration && currentSnap.fromPct < targetPct) {
                        const catchUpProgress = Math.min(elapsed / catchUpDuration, 1);
                        // Using linear progression instead of fast ease-out to avoid rapid jumps at the start
                        const catchUpEased = catchUpProgress; // linear transition
                        const displayPct = Math.min(Math.round(currentSnap.fromPct + (targetPct - currentSnap.fromPct) * catchUpEased), 99);
                        if (next[r.id] !== displayPct) { next[r.id] = displayPct; changed = true; }
                    } else {
                        // Creep within current stage
                        const creepBase = Math.max(targetPct, currentSnap.fromPct);
                        const creepGap = Math.max(nextStagePct - creepBase, 0);
                        const creep = creepGap * eased * 0.9;
                        const displayPct = Math.min(Math.round(creepBase + creep), 99);
                        if (next[r.id] !== displayPct) { next[r.id] = displayPct; changed = true; }
                    }
                }
                return changed ? next : prev;
            });
        }, 500);
        return () => clearInterval(ticker);
    }, [results]);

    const { t, lang } = useLang();
    const gptCurrentCost = gptMode === 'team' ? 0.6 : 3;
    const gptCurrentTargetEmail = gptMode === 'team' ? gptInviteEmail : gptEmail;

    // Sanitize error messages to hide supplier info from users (used for GPT errors)
    const sanitizeError = (msg) => {
        if (!msg || typeof msg !== 'string') return t('errGenericFailed');
        const blocked = /pixel|iqless|kckc|1688ai|vpixel|kpixel|upixel|api\s*key|cdkey|X-API/i;
        if (blocked.test(msg)) return t('errServiceUnavailable');
        if (/积分|余额|登录|过期|参数|不足|未启用|未配置|密码|验证|账号|邮箱|credits|balance|login|expired|password|verify|account|email/i.test(msg)) return msg;
        if (msg.length > 60 && /[a-zA-Z]/.test(msg)) return t('errGenericFailed');
        return msg;
    };

    // Fetch verification history from API
    const fetchHistory = useCallback(async () => {
        if (!liveStatusEnabled.current) return;
        try {
            const res = await fetch(`${API_BASE}/api/verify/history`);
            if (res.ok) {
                const data = await res.json();
                if (liveStatusEnabled.current && Array.isArray(data.history)) {
                    setStatusData(data.history);
                }
            }
        } catch (e) {
            console.warn('Failed to fetch verification history:', e);
        }
    }, []);

    useEffect(() => {
        liveStatusEnabled.current = showLiveStatus;
        if (!showLiveStatus) {
            setStatusData([]);
            setHoveredItem(null);
            return;
        }
        fetchHistory();
        const interval = setInterval(fetchHistory, 30000);
        return () => {
            liveStatusEnabled.current = false;
            clearInterval(interval);
        };
    }, [fetchHistory, showLiveStatus]);

    // Fetch config
    useEffect(() => {
        const fetchConfig = async () => {
            try {
                const res = await fetch(`${API_BASE}/api/config`);
                if (res.ok) {
                    const data = await res.json();
                    if (data.tipsInline) setTips(prev => prev ?? data.tipsInline);
                    if (data.features?.showSubscriptionTool !== undefined) {
                        setShowSubscriptionTool(!!data.features.showSubscriptionTool);
                    }
                    if (data.features?.showGptRechargeTab !== undefined) {
                        setShowGptRechargeTab(!!data.features.showGptRechargeTab);
                    }
                    if (data.geminiTutorialMode) {
                        setGeminiTutorialMode(data.geminiTutorialMode);
                    }
                }
            } catch (e) {
                console.warn('Failed to fetch config:', e);
            }
        };
        fetchConfig();
    }, []);

    useEffect(() => {
        if (!showGptRechargeTab && serviceTab === 'gpt') {
            setServiceTab('pixel');
        }
    }, [showGptRechargeTab, serviceTab]);

    // Sync tutorial mode with currently selected tier when user switches tier
    useEffect(() => {
        if (['threeMonth', 'g3m'].includes(verifyTier) && hasVisibleThreeMonth) {
            setGeminiTutorialMode('threeMonth');
        } else if (verifyTier === 'sheerid' && hasVisibleSheerId) {
            setGeminiTutorialMode('sheerid');
        } else if (['standard', 'pro', 'jio'].includes(verifyTier) && hasVisiblePixelGroup) {
            setGeminiTutorialMode('pixel');
        }
    }, [verifyTier, hasVisibleThreeMonth, hasVisibleSheerId, hasVisiblePixelGroup]);

    // Fetch service maintenance status
    useEffect(() => {
        const fetchServiceStatus = async () => {
            try {
                const res = await fetch(`${API_BASE}/api/service-status`);
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();
                if (!data?.upixel) throw new Error('Missing service status');
                setServiceStatus(data);
                setStatusCheck('ready');
                setShowLiveStatus(data.showLiveStatus !== false);
                if (data.tipsInline) setTips(data.tipsInline);
                try {
                    localStorage.setItem('onepass_service_status', JSON.stringify(data));
                } catch {}
            } catch (e) {
                setStatusCheck('unknown');
                console.warn('Failed to fetch service status:', e);
            }
        };
        fetchServiceStatus();
        const interval = setInterval(fetchServiceStatus, 15000);
        return () => clearInterval(interval);
    }, []);

    // Ensure selected tier is available and not hidden whenever serviceStatus loads or changes
    useEffect(() => {
        if (!serviceStatus) return;
        const stdHidden = !!(serviceStatus?.upixel?.standardHidden || serviceStatus?.hidden?.gemini_normal || serviceStatus?.manual?.gemini_normal === 'hidden');
        const proHidden = !!(serviceStatus?.upixel?.advancedHidden || serviceStatus?.hidden?.gemini_advanced || serviceStatus?.manual?.gemini_advanced === 'hidden');
        const jioHidden = !!(serviceStatus?.upixel?.jioHidden || serviceStatus?.hidden?.gemini_jio || serviceStatus?.manual?.gemini_jio === 'hidden');
        const tmHidden = !!(serviceStatus?.upixel?.threeMonthHidden || serviceStatus?.hidden?.gemini_three_month || serviceStatus?.manual?.gemini_three_month === 'hidden');
        const g3mHidden = !!(serviceStatus?.upixel?.g3mHidden || serviceStatus?.hidden?.gemini_g3m || serviceStatus?.manual?.gemini_g3m === 'hidden');
        const sheeridHidden = !!(serviceStatus?.upixel?.sheeridHidden || serviceStatus?.hidden?.gemini_sheerid || serviceStatus?.manual?.gemini_sheerid === 'hidden');

        const stdAvail = !stdHidden && serviceStatus?.upixel?.standardAvailable !== false;
        const proAvail = !proHidden && serviceStatus?.upixel?.advancedAvailable !== false && serviceStatus?.kpixel?.available !== false;
        const jioAvail = !jioHidden && serviceStatus?.upixel?.jioAvailable !== false;
        const tmAvail = !tmHidden && serviceStatus?.upixel?.threeMonthAvailable !== false;
        const g3mAvail = !g3mHidden && serviceStatus?.upixel?.g3mAvailable !== false;
        const sheeridAvail = !sheeridHidden && serviceStatus?.upixel?.sheeridAvailable !== false;

        const currentInvalid = 
            (verifyTier === 'standard' && (stdHidden || !stdAvail)) ||
            (verifyTier === 'pro' && (proHidden || !proAvail)) ||
            (verifyTier === 'jio' && (jioHidden || !jioAvail)) ||
            (verifyTier === 'threeMonth' && (tmHidden || !tmAvail)) ||
            (verifyTier === 'g3m' && (g3mHidden || !g3mAvail)) ||
            (verifyTier === 'sheerid' && (sheeridHidden || !sheeridAvail));

        if (currentInvalid) {
            // First priority: available (not maint and not hidden)
            if (stdAvail) setVerifyTier('standard');
            else if (proAvail) setVerifyTier('pro');
            else if (jioAvail) setVerifyTier('jio');
            else if (tmAvail) setVerifyTier('threeMonth');
            else if (g3mAvail) setVerifyTier('g3m');
            else if (sheeridAvail) setVerifyTier('sheerid');
            // Second priority: visible (even if in maintenance, as long as not hidden)
            else if (!stdHidden) setVerifyTier('standard');
            else if (!proHidden) setVerifyTier('pro');
            else if (!jioHidden) setVerifyTier('jio');
            else if (!tmHidden) setVerifyTier('threeMonth');
            else if (!g3mHidden) setVerifyTier('g3m');
            else if (!sheeridHidden) setVerifyTier('sheerid');
        }
    }, [serviceStatus, verifyTier]);

    // Redeem CDK — transfer credits to user account
    const handleRedeemCdk = async () => {
        if (!cdkCode.trim()) return;
        const token = getToken();
        if (!token || !user) {
            setCdkRedeemMsg(t('cdkLoginFirst'));
            setCdkRedeemStatus('error');
            return;
        }
        setCdkChecking(true);
        setCdkRedeemMsg('');
        setCdkRedeemStatus('');
        try {
            const res = await fetch(`${API_BASE}/api/cdk/redeem`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${token}`
                },
                body: JSON.stringify({ code: cdkCode })
            });
            const data = await res.json();
            if (res.ok && data.success) {
                setCdkRedeemMsg(data.message);
                setCdkRedeemStatus('success');
                setCdkCode('');
                await refreshUser(); // refresh user credits
                setTimeout(() => {
                    setShowCdkInput(false);
                    setCdkRedeemMsg('');
                    setCdkRedeemStatus('');
                }, 2000);
            } else {
                setCdkRedeemMsg(data.detail || data.message || t('cdkRedeemFailed'));
                setCdkRedeemStatus('error');
            }
        } catch (e) {
            setCdkRedeemMsg(t('cdkNetworkError'));
            setCdkRedeemStatus('error');
        } finally {
            setCdkChecking(false);
        }
    };

    // Parse batch input into account entries
    const parseBatchInput = (text) => {
        if (!text) return [];

        const accounts = [];
        const lines = text.split('\n');

        if (verifyTier === 'sheerid') {
            for (const line of lines) {
                const cleanLine = line.trim();
                if (!cleanLine || cleanLine.startsWith('#')) continue;
                const urlMatch = cleanLine.match(/https?:\/\/[^\s"'<>]+/i);
                if (urlMatch) {
                    accounts.push({
                        url: urlMatch[0],
                        email: urlMatch[0],
                        isSheerId: true,
                    });
                } else if (/^[a-fA-F0-9]{24}$/.test(cleanLine)) {
                    accounts.push({
                        url: cleanLine,
                        email: cleanLine,
                        isSheerId: true,
                    });
                }
            }
            return accounts;
        }

        for (const line of lines) {
            const cleanLine = line.trim();
            if (!cleanLine || cleanLine.startsWith('#')) continue;

            // Detect primary delimiter by priority so characters inside passwords (e.g. commas, pipes) aren't split
            let parts;
            if (/----+/.test(cleanLine)) {
                parts = cleanLine.split(/----+/);
            } else if (/---+/.test(cleanLine)) {
                parts = cleanLine.split(/---+/);
            } else if (/--+/.test(cleanLine)) {
                parts = cleanLine.split(/--+/);
            } else if (cleanLine.includes('\t')) {
                parts = cleanLine.split(/\t+/);
            } else if (/[|｜]/.test(cleanLine)) {
                parts = cleanLine.split(/[|｜]+/);
            } else {
                parts = cleanLine.split(/[,，]+|(?:\s{2,})/);
            }
            parts = parts.map(p => p.trim()).filter(p => p);

            if (parts.length < 2) continue;

            // Email regex for validation
            const emailRe = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
            // Strict Base32 2FA secret: A-Z, 2-7 only, 16-64 chars
            const totpRe = verifyTier === 'g3m' ? /^[A-Za-z2-7]{16,}=*$/ : /^[A-Za-z2-7]{16,64}$/;

            let email = '';
            let password = '';
            let totp_secret = '';
            let backupEmail = '';

            // First part must be an email (the account email)
            if (!parts[0].includes('@')) continue;
            if (emailRe.test(parts[0])) {
                email = normalizeGmailEmail(parts[0]);
            } else {
                continue;
            }

            // Second part is always the password
            if (parts.length >= 2) {
                password = parts[1];
            }

            // Remaining parts: classify as backup email, 2FA (Base32 or >=3 8-digit backup codes), or ignore (dates, countries)
            const backupCodes = [];
            if (parts.length > 2) {
                const candidates = parts.slice(2);
                for (const part of candidates) {
                    if (!part) continue;

                    // Skip pure year numbers (e.g. "2024")
                    if (/^\d{4}$/.test(part)) continue;

                    // Collect 8-digit backup codes (single, space- or comma-separated within one field)
                    if (/^\d{8}(?:[\s,，]+\d{8})*$/.test(part)) {
                        backupCodes.push(...part.split(/[\s,，]+/));
                        continue;
                    }

                    // Skip date-like patterns (e.g. "May 21", "4 Apr", "26 May")
                    if (/^(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2}$/i.test(part)) continue;
                    if (/^\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)$/i.test(part)) continue;

                    // Skip common country/region names
                    if (/^(?:Bangladesh|India|Indonesia|Pakistan|Vietnam|Philippines|Nigeria|Egypt|Brazil|Turkey|Thailand|Myanmar|Nepal|Sri Lanka|Malaysia|Cambodia|Kenya|Ghana|Tanzania|Ethiopia|Uganda|Senegal|Mali|Morocco|Tunisia|Algeria|Iraq|Iran|Afghanistan|USA|UK|Russia|China|Japan|Korea|Mexico|Colombia|Argentina|Peru|Chile|Germany|France|Spain|Italy|Netherlands|Poland|Ukraine|Romania|Portugal|Sweden|Norway|Denmark|Finland|Australia|Canada|New Zealand|Singapore|Taiwan|Hong Kong)$/i.test(part)) continue;

                    // If it's an email → backup email
                    if (emailRe.test(part)) {
                        if (!backupEmail) backupEmail = normalizeGmailEmail(part);
                        continue;
                    }

                    // If it matches 2FA pattern (strict Base32, >=16 chars) → 2FA secret
                    const key = verifyTier === 'g3m' ? part.replace(/\s+/g, '') : part;
                    if (!totp_secret && totpRe.test(key)) {
                        totp_secret = key.toUpperCase();
                        continue;
                    }

                    // Relaxed 2FA: alphanumeric only, >= 16 chars, no spaces
                    if (!totp_secret && /^[A-Za-z0-9]{16,64}$/.test(part) && part.length >= 16) {
                        totp_secret = part.toUpperCase();
                        continue;
                    }
                }
            }
            if (!totp_secret && backupCodes.length >= (verifyTier === 'g3m' ? 2 : 3)) {
                totp_secret = backupCodes.join(',');
            }

            if (email && password) {
                const acc = { email, password };
                if (backupEmail) acc.backupEmail = backupEmail;
                if (totp_secret) acc.totp_secret = totp_secret;
                accounts.push(acc);
            }
        }

        return accounts;
    };

    const getNextStandardSource = () => {
        const upixelAvailable = Boolean(serviceStatus?.upixel?.available);
        const ypixelAvailable = Boolean(serviceStatus?.ypixel?.available || serviceStatus?.upixel?.ypixelUp);

        if (upixelAvailable && ypixelAvailable) {
            let nextSource = standardRouteRef.current;
            if (!nextSource) {
                try {
                    nextSource = window.localStorage.getItem('verify-standard-next-source') || 'pixel';
                } catch {
                    nextSource = 'pixel';
                }
            }
            const resolvedSource = nextSource === 'ypixel' ? 'ypixel' : 'pixel';
            const followingSource = resolvedSource === 'pixel' ? 'ypixel' : 'pixel';
            standardRouteRef.current = followingSource;
            try {
                window.localStorage.setItem('verify-standard-next-source', followingSource);
            } catch {
                // ignore storage failures
            }
            return resolvedSource;
        }

        if (upixelAvailable) return 'pixel';
        if (ypixelAvailable) return 'ypixel';
        return 'pixel';
    };

    const normalize2faSecret = (raw) => {
        const text = (raw || '').trim();
        if (!text) return '';
        const tokens = text.split(/[\s,，;；]+/).filter(Boolean);
        if (tokens.length >= (verifyTier === 'g3m' ? 2 : 3) && tokens.every(tok => /^\d{8}$/.test(tok))) {
            return tokens.join(',');
        }
        return text.replace(/\s+/g, '');
    };

    const buildJobPlan = (account) => {
        const normalizedTotp = normalize2faSecret(account.totp_secret);

        if (verifyTier === 'sheerid') {
            const raw = account.url || account.email || '';
            const vidMatch = raw.match(/verificationId=([a-fA-F0-9]{20,32})/i);
            const extractedVid = vidMatch ? vidMatch[1] : '';
            const sheeridEmail = extractedVid ? `sheerid_${extractedVid.slice(0, 12)}` : (raw.startsWith('sheerid_') ? raw : `sheerid_${raw.slice(0, 12)}`);
            return {
                apiUrl: `${API_BASE}/api/pixel/jobs`,
                payload: { url: raw, email: sheeridEmail, mode: 'sheerid' },
                source: 'pixel_sheerid',
                totalStages: 0,
            };
        }

        if (verifyTier === 'threeMonth' || verifyTier === 'g3m') {
            const g3m = verifyTier === 'g3m';
            return {
                apiUrl: `${API_BASE}/api/pixel/jobs`,
                payload: { email: account.email, password: account.password, totp_secret: normalizedTotp, mode: g3m ? 'g3m' : 'xiaomi_3m' },
                source: g3m ? 'pixel_g3m' : 'pixel_three_month',
                totalStages: 6,
            };
        }

        if (verifyTier === 'jio') {
            return {
                apiUrl: `${API_BASE}/api/pixel/jobs`,
                payload: { email: account.email, password: account.password, totp_secret: normalizedTotp, mode: 'jio' },
                source: 'pixel_jio',
                totalStages: 6,
            };
        }

        if (verifyTier === 'pro') {
            const kpixelUp = Boolean(serviceStatus?.kpixel?.kpixelUp);
            const vpixelUp = Boolean(serviceStatus?.kpixel?.vpixelUp);

            if (kpixelUp || vpixelUp) {
                return {
                    apiUrl: `${API_BASE}/api/kpixel/jobs`,
                    payload: { email: account.email, password: account.password, twofa: normalizedTotp },
                    source: 'kpixel',
                    totalStages: 0,
                };
            }

            return {
                apiUrl: `${API_BASE}/api/pixel/jobs`,
                payload: { email: account.email, password: account.password, totp_secret: normalizedTotp, mode: 'auto' },
                source: 'pixel',
                totalStages: 6,
            };
        }

        const standardSource = getNextStandardSource();
        if (standardSource === 'ypixel') {
            return {
                apiUrl: `${API_BASE}/api/ypixel/jobs`,
                payload: { email: account.email, password: account.password, twofa: normalizedTotp, recovery_email: account.backupEmail || '' },
                source: 'ypixel',
                totalStages: 0,
            };
        }

        return {
            apiUrl: `${API_BASE}/api/pixel/jobs`,
            payload: { email: account.email, password: account.password, totp_secret: normalizedTotp },
            source: 'pixel',
            totalStages: 6,
        };
    };

    // Submit a single account — routes to UPixel, YPixel, or KPixel/VPixel based on tier
    const submitOneJob = async (account, resultId, plan) => {
        const jobPlan = plan || buildJobPlan(account);
        const { apiUrl, payload, source: jobSourceDefault } = jobPlan;
        const token = getToken();

        try {
            const resp = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
                },
                body: JSON.stringify(payload)
            });

            if (!resp.ok) {
                const err = await resp.json().catch(() => ({ detail: resp.statusText }));
                const detail = err.detail;

                if (detail && typeof detail === 'object') {
                    if (detail.code === 'already_processed') {
                        const msg = detail.result_msg || detail.message || t('verifySuccess');
                        const url = detail.url || '';
                        setResults(prev => prev.map(r =>
                            r.id === resultId ? {
                                ...r,
                                status: 'success',
                                message: `✅ ${msg}`,
                                url: url,
                                stageLabel: 'DONE',
                                totalStages: 0,
                            } : r
                        ));
                        await refreshUser();
                        fetchHistory();
                        fetchUserHistory('pixel');
                        return;
                    } else if (detail.code === 'already_queued' || (detail.code === 'g3m_result_unconfirmed' && detail.job_id)) {
                        const msg = detail.message || t('submitted');
                        const jobId = detail.job_id || '';
                        setResults(prev => prev.map(r =>
                            r.id === resultId ? {
                                ...r,
                                jobId,
                                verificationId: jobId,
                                tier: verifyTier,
                                source: jobSourceDefault,
                                message: msg,
                                status: 'processing',
                            } : r
                        ));
                        if (jobId) {
                            if (jobSourceDefault === 'kpixel' || jobSourceDefault === 'vpixel' || jobSourceDefault === 'ypixel') {
                                const statusUrl = jobSourceDefault === 'vpixel'
                                    ? `${API_BASE}/api/vpixel/jobs/${jobId}/status`
                                    : jobSourceDefault === 'ypixel'
                                        ? `${API_BASE}/api/ypixel/jobs/${jobId}/status`
                                        : `${API_BASE}/api/kpixel/jobs/${jobId}/status`;
                                pollKPixelJob(jobId, resultId, statusUrl);
                            } else {
                                pollJob(jobId, resultId, pixelPollMs(jobSourceDefault));
                            }
                        }
                        return;
                    }
                }

                const rawMsg = detail && typeof detail === 'object'
                    ? (detail.message || JSON.stringify(detail))
                    : (typeof detail === 'string' ? detail : JSON.stringify(err));
                setResults(prev => prev.map(r =>
                    r.id === resultId ? { ...r, status: 'failed', message: `❌ ${rawMsg}` } : r
                ));
                return;
            }

            const data = await resp.json();
            const jobId = data.job_id || String(data.task_id || '');
            const jobSource = data.source || jobSourceDefault;

            if (data.status === 'failed') {
                const errDesc = data.result_msg || data.error || t('verifyFailed');
                setResults(prev => prev.map(r =>
                    r.id === resultId ? {
                        ...r,
                        jobId,
                        verificationId: jobId,
                        tier: verifyTier,
                        source: jobSource,
                        status: 'failed',
                        message: `❌ ${errDesc}`,
                        errorCode: data.error || '',
                    } : r
                ));
                await refreshUser();
                return;
            }

            // Update with job ID and start polling
            setResults(prev => {
                const sseItemIndex = prev.findIndex(r => (r.verificationId === jobId || r.jobId === jobId) && r.id !== resultId);
                if (sseItemIndex >= 0) {
                    return prev.filter(r => r.id !== resultId);
                }
                return prev.map(r =>
                    r.id === resultId ? {
                        ...r,
                        jobId,
                        verificationId: jobId,
                        url: r.url || data.url || account.url || '',
                        tier: verifyTier,
                        source: jobSource,
                        upstreamStatus: data.status || undefined,
                        message: data.message || t('submitted'),
                        ...queueFields(data),
                        stageLabel: data.stage_label || '',
                        stage: data.stage ?? r.stage,
                    } : r
                );
            });

            // Start polling this job based on source
            if (jobSource === 'kpixel' || jobSource === 'vpixel' || jobSource === 'ypixel') {
                const statusUrl = jobSource === 'vpixel'
                    ? `${API_BASE}/api/vpixel/jobs/${jobId}/status`
                    : jobSource === 'ypixel'
                        ? `${API_BASE}/api/ypixel/jobs/${jobId}/status`
                        : `${API_BASE}/api/kpixel/jobs/${jobId}/status`;
                pollKPixelJob(jobId, resultId, statusUrl);
            } else {
                pollJob(jobId, resultId, pixelPollMs(jobSource));
            }

        } catch (e) {
            setResults(prev => prev.map(r =>
                r.id === resultId ? { ...r, status: 'failed', message: `❌ ${e.message}` } : r
            ));
        }
    };

    // Poll KPixel/VPixel job status (same response format)
    const pollKPixelJob = (taskId, resultId, statusUrl) => {
        const url = statusUrl || `${API_BASE}/api/kpixel/jobs/${taskId}/status`;
        const intervalId = setInterval(async () => {
            try {
                const resp = await fetch(url, { method: 'POST' });
                if (!resp.ok) return;
                const data = await resp.json();
                if (!data.success) return;

                const info = data.data || {};
                const status = info.status || '';
                const message = info.message || '';
                const source = statusUrl?.includes('/vpixel/')
                    ? 'vpixel'
                    : statusUrl?.includes('/ypixel/')
                        ? 'ypixel'
                        : 'kpixel';

                if (status === 'Success') {
                    clearInterval(intervalId);
                    delete pollingRefs.current[resultId];
                    await confirmRemoteSuccess(source, taskId);
                    const resultUrl = info.url || '';
                    setResults(prev => prev.map(r =>
                        r.id === resultId ? {
                            ...r,
                            status: 'success',
                            message: `✅ ${message || t('verifySuccess')}`,
                            url: resultUrl,
                            stageLabel: 'DONE',
                            totalStages: 0,
                        } : r
                    ));
                    await refreshUser();
                    fetchUserHistory('pixel');
                } else if (status === 'Failed') {
                    clearInterval(intervalId);
                    delete pollingRefs.current[resultId];
                    setResults(prev => prev.map(r =>
                        r.id === resultId ? {
                            ...r,
                            status: 'failed',
                            message: `❌ ${message || t('verifyFailed')}`,
                        } : r
                    ));
                } else {
                    // Pending or Running
                    setResults(prev => prev.map(r =>
                        r.id === resultId ? {
                            ...r,
                            message: status === 'Running'
                                ? `🔄 ${message || t('running') + '...'}`
                                : t('queueing'),
                            stageLabel: status === 'Running' ? t('running') : t('queuePosition'),
                        } : r
                    ));
                }
            } catch (e) {
                console.warn('KPixel poll error:', e);
            }
        }, 3000);
        pollingRefs.current[resultId] = intervalId;
    };

    // Poll a job until success/failed
    const handleCancelJob = async (jobId, resultId) => {
        if (!jobId || cancellingJobs.has(jobId)) return;
        // Find the email for this result to show in the confirm dialog
        const targetResult = results.find(r => r.id === resultId || r.jobId === jobId);
        setCancelConfirmData({ jobId, resultId, email: targetResult?.email || '' });
    };

    const executeCancelJob = async () => {
        if (!cancelConfirmData) return;
        const { jobId, resultId } = cancelConfirmData;
        setCancelConfirmData(null);

        setCancellingJobs(prev => new Set(prev).add(jobId));
        try {
            const token = getToken();
            const resp = await fetch(`${API_BASE}/api/pixel/jobs/${jobId}/cancel`, {
                method: 'POST',
                headers: { 'Authorization': `Bearer ${token}` },
            });
            const data = await resp.json();
            if (resp.ok && data.success) {
                // Stop polling for this job
                if (pollingRefs.current[resultId]) {
                    clearInterval(pollingRefs.current[resultId]);
                    delete pollingRefs.current[resultId];
                }
                // Update result status and mark as terminal so SSE won't overwrite it
                setResults(prev => prev.map(r =>
                    (r.id === resultId || r.jobId === jobId)
                        ? { ...r, status: 'failed', message: `🚫 ${t('cancelSuccess')}`, _cancelled: true }
                        : r
                ));
                refreshUser();
            } else {
                alert(data.detail || t('cancelFailed'));
            }
        } catch (e) {
            console.error('Cancel job error:', e);
            alert(t('cancelFailed'));
        } finally {
            setCancellingJobs(prev => {
                const next = new Set(prev);
                next.delete(jobId);
                return next;
            });
        }
    };

    const pollJob = (jobId, resultId, intervalMs = 3000) => {
        if (pollingRefs.current[resultId]) return;
        const intervalId = setInterval(async () => {
            try {
                const resp = await fetch(`${API_BASE}/api/pixel/jobs/${jobId}`);
                if (!resp.ok) return;
                const data = await resp.json();

                const status = data.status;
                const stage = data.stage || 0;
                const totalStages = data.total_stages || 6;
                const stageLabel = data.stage_label || '';
                const elapsed = data.elapsed_seconds || 0;

                if (status === 'success') {
                    clearInterval(intervalId);
                    delete pollingRefs.current[resultId];
                    if (data.mode !== 'g3m') await confirmRemoteSuccess('pixel', jobId);
                    const url = data.url || '';
                    setResults(prev => prev.map(r =>
                        r.id === resultId ? {
                            ...r,
                            status: 'success',
                            message: r.tier === 'sheerid' ? (data.result_msg || '✅ SheerID 认证成功') : (['threeMonth', 'g3m'].includes(r.tier) || r.source === 'pixel_g3m' ? (data.result_msg || '✅ 3-Month 订阅成功') : (r.tier === 'jio' ? (data.result_msg || '✅ 激活成功') : (r.tier === 'pro' ? t('subscribeSuccess') : t('fetchSuccess')))),
                            url,
                            stage,
                            totalStages,
                            stageLabel: 'DONE',
                            elapsed: Math.round(elapsed),
                        } : r
                    ));
                    await refreshUser();
                    fetchHistory();
                    fetchUserHistory('pixel');
                } else if (status === 'failed') {
                    clearInterval(intervalId);
                    delete pollingRefs.current[resultId];
                    const error = data.error || 'UNKNOWN_ERROR';
                    const resultMsg = data.result_msg || '';
                    const errorDesc = resultMsg || error;
                    setResults(prev => prev.map(r =>
                        r.id === resultId ? {
                            ...r,
                            status: 'failed',
                            message: `❌ ${errorDesc}`,
                            errorCode: error,
                            stage,
                            totalStages,
                            stageLabel,
                            elapsed: Math.round(elapsed),
                        } : r
                    ));
                } else if (status === 'cancelled') {
                    clearInterval(intervalId);
                    delete pollingRefs.current[resultId];
                    setResults(prev => prev.map(r =>
                        r.id === resultId ? {
                            ...r,
                            status: 'failed',
                            message: `🚫 ${t('cancelSuccess')}`,
                            elapsed: Math.round(elapsed),
                        } : r
                    ));
                    await refreshUser();
                } else {
                    // queued or running — update progress
                    setResults(prev => prev.map(r =>
                        r.id === resultId ? {
                            ...r,
                            stage,
                            totalStages,
                            stageLabel,
                            elapsed: Math.round(elapsed),
                            upstreamStatus: status,
                            ...queueFields(data),
                            message: status === 'running'
                                ? (stageLabel ? `🔄 ${stageLabel}` : (totalStages > 0 ? `${Math.min(Math.round((stage / totalStages) * 100), 99)}%` : '🔄 处理中...'))
                                : data.queue_position >= 0
                                    ? t('queueWaiting').replace('{pos}', data.queue_position)
                                    : t('queueing'),
                        } : r
                    ));
                }
            } catch (e) {
                console.warn('Poll error:', e);
            }
        }, intervalMs);

        pollingRefs.current[resultId] = intervalId;
    };

    // Cleanup polling on unmount
    useEffect(() => {
        return () => {
            Object.values(pollingRefs.current).forEach(id => clearInterval(id));
            if (userSseRef.current) {
                userSseRef.current.close();
                userSseRef.current = null;
            }
        };
    }, []);

    const mapUserSseEventToResult = useCallback((event) => {
        if (!event || event.type !== 'progress') return null;
        const verificationId = event.vid || '';
        if (!verificationId) return null;

        const isTerminal = event.step === 'result';
        const mappedStatus = isTerminal
            ? (event.success ? 'success' : 'failed')
            : 'processing';

        let msg = event.message || (mappedStatus === 'processing' ? t('processingMsg') : '');

        return {
            id: verificationId,
            verificationId,
            email: event.submitEmail || event.link || '',
            source: event.source || 'pixel',
            status: mappedStatus,
            upstreamStatus: ['queued', 'running', 'success', 'failed', 'cancelled'].includes(event.status) ? event.status : undefined,
            timestamp: new Date().toISOString(),
            message: msg,
            stage: event.stage != null ? event.stage : undefined,
            totalStages: event.totalStages > 0 ? event.totalStages : undefined,
            stageLabel: event.stageLabel || '',
            url: event.url || '',
            jobId: verificationId,
            elapsed: event.elapsed ? Math.round(event.elapsed) : 0,
            ...queueFields(event),
        };
    }, [t]);

    const upsertLiveResult = useCallback((incoming) => {
        if (!incoming?.verificationId) return;
        setResults(prev => {
            let index = prev.findIndex(item =>
                item.verificationId === incoming.verificationId ||
                item.jobId === incoming.verificationId ||
                item.id === incoming.verificationId
            );

            // Race condition: SSE arrived before POST request returned the jobId.
            // Match against any pending item with same email and empty verificationId.
            if (index === -1 && incoming.email) {
                index = prev.findIndex(item => 
                    !item.verificationId && !item.jobId && item.email === incoming.email && item.status === 'processing'
                );
            }

            // Fallback for SheerID: match by verificationId in url/email, or pending sheerid item
            if (index === -1 && (incoming.source === 'pixel_sheerid' || incoming.email?.startsWith('sheerid_') || incoming.url?.includes('sheerid.com'))) {
                const incomingCode = (incoming.email || '').replace('sheerid_', '') || (incoming.url?.match(/verificationId=([a-fA-F0-9]+)/i)?.[1]?.slice(0, 12) ?? '');
                index = prev.findIndex(item => {
                    if (item.verificationId || item.jobId || item.status !== 'processing') return false;
                    if (item.tier === 'sheerid' || item.isSheerId) {
                        if (incomingCode && (item.email?.includes(incomingCode) || item.url?.includes(incomingCode))) return true;
                        return true;
                    }
                    return false;
                });
            }

            if (index >= 0) {
                const next = [...prev];
                // If user already cancelled this job locally, don't let SSE overwrite it
                if (next[index]._cancelled) return prev;
                // Filter out falsy values from incoming so we don't overwrite
                // existing non-empty fields (e.g. url, tier) with empty strings
                const filtered = {};
                for (const [k, v] of Object.entries(incoming)) {
                    if (v !== '' && v !== undefined && v !== null) {
                        filtered[k] = v;
                    }
                }
                // Preserve last known queue position — don't let -1 overwrite a valid position
                if (isG3m(incoming)) {
                    filtered.stageLabel = incoming.stageLabel;
                } else if ((filtered.queuePosition === undefined || filtered.queuePosition < 0) && next[index].queuePosition >= 0) {
                    filtered.queuePosition = next[index].queuePosition;
                }
                next[index] = {
                    ...next[index],
                    ...filtered,
                    id: next[index].id,
                    jobId: incoming.verificationId,
                    verificationId: incoming.verificationId,
                    url: next[index].url || incoming.url || '',
                    timestamp: incoming.timestamp || next[index].timestamp,
                };
                return next;
            }

            return [incoming, ...prev];
        });
    }, []);

    useEffect(() => {
        const token = getToken();
        if (!token || !user) return;

        let cancelled = false;

        const refreshPixelHistory = async () => {
            try {
                const res = await fetch(`${API_BASE}/api/user/verify-history`, {
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                if (!res.ok) return;
                const data = await res.json();
                const all = Array.isArray(data.history) ? data.history : [];
                setHistoryData(all.filter(item => item.type === 'pixel'));
            } catch (e) {
                console.warn('Failed to refresh pixel history from SSE:', e);
            }
        };

        const restoreActiveVerifications = async () => {
            try {
                const res = await fetch(`${API_BASE}/api/user/active-verifications`, {
                    headers: { 'Authorization': `Bearer ${token}` }
                });
                if (!res.ok) return;
                const data = await res.json();
                const activeItems = Array.isArray(data.items) ? data.items : [];
                if (cancelled || activeItems.length === 0) return;

                const restored = activeItems.map(item => ({
                    id: item.verificationId || item.id,
                    verificationId: item.verificationId || item.id,
                    email: item.email || '',
                    source: item.source || 'pixel',
                    status: item.status === 'pass' ? 'success' : (item.status === 'failed' ? 'failed' : 'processing'),
                    timestamp: item.timestamp || new Date().toISOString(),
                    message: item.message || t('processingMsg'),
                    stage: item.stage || 0,
                    totalStages: item.totalStages || 0,
                    stageLabel: item.stageLabel || '',
                    url: item.url || '',
                    jobId: item.verificationId || item.id,
                    elapsed: item.elapsed ? Math.round(item.elapsed) : 0,
                    ...queueFields(item),
                    upstreamStatus: item.upstreamStatus,
                }));

                for (const item of restored) {
                    if (item.source === 'pixel' || item.source.startsWith('pixel_')) {
                        pollJob(item.jobId, item.id, pixelPollMs(item.source));
                    }
                }

                setResults(prev => {
                    const existingKeys = new Set(prev.map(item => item.verificationId || item.jobId || item.id));
                    const merged = restored.filter(item => !existingKeys.has(item.verificationId));
                    return [...merged, ...prev];
                });
            } catch (e) {
                console.warn('Failed to restore active verifications:', e);
            }
        };

        restoreActiveVerifications();

        const sse = new EventSource(`${API_BASE}/api/user/verify-stream?authorization=${encodeURIComponent(`Bearer ${token}`)}`);
        userSseRef.current = sse;

        sse.onmessage = (evt) => {
            try {
                const payload = JSON.parse(evt.data);
                // GPT Plus API wait message tracking
                if (gptRechargingRef.current && payload.source === 'gpt' && payload.step === 'processing' && payload.message) {
                    setGptWaitMsg(payload.message);
                    return;
                }
                const mapped = mapUserSseEventToResult(payload);
                if (mapped) {
                    upsertLiveResult(mapped);
                    if (mapped.status !== 'processing') {
                        refreshUser();
                        refreshPixelHistory();
                    }
                }
            } catch (e) {
                console.warn('User SSE parse error:', e);
            }
        };

        sse.onerror = () => {
            if (userSseRef.current === sse) {
                sse.close();
                userSseRef.current = null;
            }
        };

        return () => {
            cancelled = true;
            if (userSseRef.current === sse) {
                sse.close();
                userSseRef.current = null;
            }
        };
    }, [user, getToken, mapUserSseEventToResult, upsertLiveResult, refreshUser, t]);

    // Handle submit
    const handleVerify = async () => {
        if (!user) {
            alert(t('alertLoginFirst'));
            return;
        }
        if (user.status === 'suspended') {
            const suspendedResult = {
                id: Date.now(),
                email: '',
                status: 'failed',
                timestamp: new Date().toISOString(),
                message: `🚫 ${t('alertAccountSuspended')}`,
                stage: 0,
                totalStages: 0,
                stageLabel: '',
                url: '',
                jobId: '',
                verificationId: '',
                source: '',
            };
            setResults(prev => [suspendedResult, ...prev]);
            return;
        }
        if ((user.credits || 0) < tierCost) {
            alert(t('alertInsufficientCredits').replace('{cost}', tierCost).replace('{current}', user.credits || 0));
            return;
        }

        if (isCurrentTierInMaint) {
            alert(t('underMaintenance') || '该验证服务正在维护中，无法提交');
            return;
        }

        let accounts = [];

        if (submitMode === 'single') {
            if (verifyTier === 'sheerid') {
                if (!singleSheerIdUrl.trim()) {
                    alert(t('alertFillAll'));
                    return;
                }
                const trimmedUrl = singleSheerIdUrl.trim();
                accounts = [{
                    url: trimmedUrl,
                    email: trimmedUrl,
                    isSheerId: true,
                }];
            } else {
                if (!singleEmail.trim() || !singlePassword.trim() || !singleTotp.trim()) {
                    alert(t('alertFillAll'));
                    return;
                }
                if (serviceTab === 'pixel' && !singleEmail.trim().toLowerCase().endsWith('@gmail.com')) {
                    setEmailError(t('alertGmailOnly'));
                    return;
                }
                // Validate TOTP secret: must be Base32 (letters+digits), not a pure-digit code
                const trimmedTotp = normalize2faSecret(singleTotp);
                if (/^\d{4,8}$/.test(trimmedTotp)) {
                    setTotpError(t('alertTotpNotSecret'));
                    return;
                }
                if (verifyTier === 'threeMonth') {
                    const cleanB32 = trimmedTotp.toUpperCase().replace(/=+$/, '');
                    if (!/^[A-Z2-7]{16,64}$/.test(cleanB32)) {
                        setTotpError(t('alertTotpInvalidBase32'));
                        return;
                    }
                }
                accounts = [{ email: normalizeGmailEmail(singleEmail), password: singlePassword.trim(), totp_secret: trimmedTotp }];
            }
        } else {
            accounts = parseBatchInput(batchInput);
            if (accounts.length === 0) {
                alert(t('alertInvalidFormat'));
                return;
            }
        }

        if (verifyTier === 'g3m' && accounts.some(account => {
            const secret = normalize2faSecret(account.totp_secret).toUpperCase();
            const codes = secret.split(',');
            const validCodes = codes.length === 2 && codes[0] !== codes[1] && codes.every(code => /^\d{8}$/.test(code));
            return !validCodes && (!/^[A-Z2-7]{16,}=*$/.test(secret) || /^\d+=*$/.test(secret));
        })) {
            if (submitMode === 'single') setTotpError(t('g3mHint'));
            else alert(t('g3mHint'));
            return;
        }
        setVerifyStatus('processing');

        const jobPlans = accounts.map(acc => buildJobPlan(acc));

        // Create result items
        const resultItems = accounts.map((acc, i) => {
            const isSheerId = verifyTier === 'sheerid' || acc.isSheerId;
            let vid = '';
            if (isSheerId) {
                const raw = acc.url || acc.email || '';
                const m = raw.match(/verificationId=([a-fA-F0-9]{20,32})/i);
                if (m) vid = m[1];
            }
            const sheeridEmail = vid ? `sheerid_${vid.slice(0, 12)}` : (acc.email || '');
            return {
                id: Date.now() + i,
                email: isSheerId ? sheeridEmail : acc.email,
                status: 'processing',
                timestamp: new Date().toISOString(),
                message: t('submitted'),
                stage: 0,
                totalStages: jobPlans[i].totalStages,
                stageLabel: '',
                url: isSheerId ? (acc.url || acc.email) : '',
                jobId: '',
                verificationId: '',
                source: jobPlans[i].source,
                tier: verifyTier,
                accountData: acc,
            };
        });
        setResults(prev => [...resultItems, ...prev]);

        // Submit all jobs
        for (let i = 0; i < accounts.length; i++) {
            await submitOneJob(accounts[i], resultItems[i].id, jobPlans[i]);
            // Small delay between batch submissions
            if (i < accounts.length - 1) {
                await new Promise(r => setTimeout(r, 500));
            }
        }

        setVerifyStatus('ready');
        if (submitMode === 'single') {
            if (verifyTier === 'sheerid') {
                setSingleSheerIdUrl('');
            } else {
                setSingleEmail('');
                setSinglePassword('');
                setSingleTotp('');
            }
        } else {
            setBatchInput('');
        }
    };

    const handleResubmit = async (result) => {
        if (!user) {
            alert(t('alertLoginFirst'));
            return;
        }
        if (user.status === 'suspended') {
            alert(t('alertAccountSuspended'));
            return;
        }
        if ((user.credits || 0) < tierCost) {
            alert(t('alertInsufficientCredits').replace('{cost}', tierCost).replace('{current}', user.credits || 0));
            return;
        }
        if (!result.accountData) {
            return;
        }

        const plan = buildJobPlan(result.accountData);

        setResults(prev => prev.map(r =>
            r.id === result.id ? {
                ...r,
                status: 'processing',
                timestamp: new Date().toISOString(),
                message: t('submitted'),
                stage: 0,
                totalStages: plan.totalStages,
                stageLabel: '',
                url: '',
                jobId: '',
                verificationId: '',
                source: plan.source,
                ...queueFields({}),
                upstreamStatus: undefined,
            } : r
        ));

        await submitOneJob(result.accountData, result.id, plan);
    };

    const handleClear = () => {
        // Stop all polling
        Object.values(pollingRefs.current).forEach(id => clearInterval(id));
        pollingRefs.current = {};
        setResults([]);
    };

    const confirmRemoteSuccess = useCallback(async (source, jobId) => {
        const token = getToken();
        if (!token || !source || !jobId) return null;
        const confirmUrl = source === 'pixel'
            ? `${API_BASE}/api/pixel/jobs/${jobId}/confirm`
            : source === 'vpixel'
                ? `${API_BASE}/api/vpixel/jobs/${jobId}/confirm`
                : source === 'ypixel'
                    ? `${API_BASE}/api/ypixel/jobs/${jobId}/confirm`
                    : `${API_BASE}/api/kpixel/jobs/${jobId}/confirm`;
        try {
            const resp = await fetch(confirmUrl, {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` }
            });
            return await resp.json().catch(() => null);
        } catch (e) {
            console.warn('confirm success failed:', e);
            return null;
        }
    }, [getToken]);

    // Save completed results to history
    useEffect(() => {
        // no-op: history is now fetched from API
    }, [results]);

    // Fetch user history from API
    const fetchUserHistory = useCallback(async (type) => {
        const token = getToken();
        if (!token) return;
        try {
            const res = await fetch(`${API_BASE}/api/user/verify-history`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });
            if (res.ok) {
                const data = await res.json();
                const all = data.history || [];
                if (type === 'pixel') {
                    setHistoryData(all.filter(h => h.type === 'pixel'));
                } else if (type === 'gpt') {
                    setGptHistoryData(all.filter(h => h.type === 'gpt'));
                } else {
                    setHistoryData(all.filter(h => h.type === 'pixel'));
                    setGptHistoryData(all.filter(h => h.type === 'gpt'));
                }
            }
        } catch (e) {
            console.warn('Failed to fetch user history:', e);
        }
    }, [getToken]);

    // Reset GPT history view when switching tabs
    useEffect(() => {
        setShowGptHistory(false);
        setGptHistoryData([]);
    }, [gptMode]);

    const clearHistory = () => {
        setHistoryData([]);
        setShowHistory(false);
    };

    const clearGptHistory = () => {
        setGptHistoryData([]);
        setShowGptHistory(false);
    };

    const getStatusBadge = () => {
        switch (verifyStatus) {
            case 'processing':
                return <span className="badge badge-warning"><span className="pulse-dot"></span>{t('statusSubmitting')}</span>;
            case 'success':
                return <span className="badge badge-success">✓ {t('statusComplete')}</span>;
            default:
                return <span className="badge badge-info">● {t('statusReady')}</span>;
        }
    };

    const handleCopyUrl = async (url, e) => {
        if (e) {
            e.preventDefault();
            e.stopPropagation();
        }
        if (!url) return;
        const ok = await copyToClipboard(url);
        if (ok) {
            setCopiedUrl(url);
            if (e && e.currentTarget) {
                const btn = e.currentTarget;
                btn.classList.add('copied');
                setTimeout(() => btn.classList.remove('copied'), 2000);
            }
            setTimeout(() => setCopiedUrl(prev => (prev === url ? null : prev)), 2000);
        }
    };

    const formatTime = (timestamp) => {
        if (!timestamp) return '-';
        const diff = Date.now() - (typeof timestamp === 'string' ? new Date(timestamp).getTime() : timestamp);
        const seconds = Math.floor(diff / 1000);
        const minutes = Math.floor(seconds / 60);
        if (minutes < 1) return t('justNow');
        if (minutes < 60) return `${minutes}${t('minutesAgo')}`;
        return `${Math.floor(minutes / 60)}${t('hoursAgo')}`;
    };


    const maskEmail = (email) => {
        if (!email) return '';
        if (email.startsWith('http')) {
            const vidMatch = email.match(/verificationId=([a-fA-F0-9]+)/i);
            if (vidMatch) return `SheerID: ${vidMatch[1].slice(0, 8)}...${vidMatch[1].slice(-4)}`;
            if (email.length > 36) return `${email.slice(0, 24)}...${email.slice(-8)}`;
        }
        return email;
    };



    // Stats
    const liveStats = {
        pass: statusData.filter(d => d.status === 'pass').length,
        failed: statusData.filter(d => d.status === 'failed').length,
        processing: statusData.filter(d => d.status === 'processing').length,
        cancel: statusData.filter(d => d.status === 'cancel').length
    };

    const batchCount = submitMode === 'batch' ? parseBatchInput(batchInput).length : 0;

    // Fire confetti when a new success result appears
    useEffect(() => {
        const newSuccess = results.find(
            r => r.status === 'success' && !seenSuccessIdsRef.current.has(r.id)
        );
        if (newSuccess) {
            seenSuccessIdsRef.current.add(newSuccess.id);
            // Wait a frame for DOM to paint the success item, then grab its rect
            requestAnimationFrame(() => {
                const el = resultItemRefs.current[newSuccess.id];
                if (el) {
                    const rect = el.getBoundingClientRect();
                    setConfettiOrigin({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
                }
                setConfettiTrigger(prev => prev + 1);
            });
        }
        // Also track to not re-fire on page load
        results.forEach(r => {
            if (r.status === 'success') seenSuccessIdsRef.current.add(r.id);
        });
    }, [results]);

    return (
        <>
        <div className="verify-page">
            <ConfettiBurst origin={confettiOrigin} trigger={confettiTrigger} duration={3200} />
            <div className="container">
                {/* Header */}
                <div className="welcome-section">
                    <div className="welcome-content">
                        <div className="verify-title-row">
                            <h1 className="welcome-title">
                                <span className="gradient-text">
                                    {effectiveTutorialMode === 'sheerid' && serviceTab === 'pixel' ? t('welcomeTitleSheerId') : t('welcomeTitle')}
                                </span>
                            </h1>
                            <span className={`service-health ${serviceHealth}`} role="status">
                                {t({
                                    operational: 'serviceOperational',
                                    maintenance: 'underMaintenance',
                                    checking: 'serviceChecking',
                                    unknown: 'serviceUnknown',
                                }[serviceHealth])}
                            </span>
                        </div>
                        <p className="welcome-desc">
                            {effectiveTutorialMode === 'sheerid' && serviceTab === 'pixel' ? t('welcomeDescSheerId') : t('welcomeDesc')}
                        </p>
                    </div>
                    <div className="quick-actions">
                        {/* 订阅工具按钮已隐藏，可在后台设置中重新启用 */}
                        {/* <a href="/ghelper.html" target="_blank" rel="noopener noreferrer" className="api-entry-pill">
                            订阅工具
                        </a> */}
                        <a href="https://ocnklud9ghxt.feishu.cn/wiki/HVq2wiNPhiLX4FkctcDcftaFnHb" target="_blank" rel="noopener noreferrer" className="api-entry-pill">
                            {t('tutorialsAndErrors')}
                        </a>
                        <Link to="/api-docs" className="api-entry-pill">
                            <span className="api-entry-dot"></span>
                            API
                        </Link>
                    </div>
                </div>

                {/* Top-level Service Tabs */}
                {false && showGptRechargeTab && (
                    <div className="service-tabs">
                        <button
                            className={`service-tab ${serviceTab === 'pixel' ? 'active' : ''}`}
                            onClick={() => setServiceTab('pixel')}
                        >
                            <span>{t('geminiVerify')}</span>
                        </button>
                        <button
                            className={`service-tab service-tab-gpt ${serviceTab === 'gpt' ? 'active' : ''}`}
                            onClick={() => setServiceTab('gpt')}
                        >
                            <span>{t('gptRecharge')}</span>
                            {serviceStatus?.gpt?.available === false && (
                                <span style={{ fontSize: '10px', color: '#dc2626', fontWeight: 600, marginLeft: '6px' }}>{t('maintenance')}</span>
                            )}
                        </button>
                    </div>
                )}

                {/* Guide / Tutorial Toggle */}
                <div className="guide-toggle-bar" onClick={() => setShowGuide(!showGuide)}>
                    <span className="guide-toggle-label">
                        <span className="guide-toggle-icon">📖</span>
                        {t('guideToggle')}
                    </span>
                    <span className={`guide-toggle-arrow ${showGuide ? 'open' : ''}`}>▾</span>
                </div>

                {showGuide && (
                    <div className="guide-section">
                        {/* Credits Rules + Invite (merged) */}
                        <div className="guide-card guide-card-credits">
                            <div className="guide-card-header">
                                <span className="guide-card-icon">💰</span>
                                <h3>{t('creditsRulesTitle')}</h3>
                            </div>
                            <div className="guide-card-body">
                                <div className="credits-price-grid">
                                    {!isStdHidden && (
                                        <div className="credits-price-item">
                                            <div className="credits-price-service">
                                                <span className="credits-dot gemini"></span>
                                                {t('geminiStandard')}
                                            </div>
                                            <span className="credits-price-val">-2 {t('credits')}</span>
                                        </div>
                                    )}
                                    {!isProHidden && (
                                        <div className="credits-price-item">
                                            <div className="credits-price-service">
                                                <span className="credits-dot pro"></span>
                                                {t('geminiPro')}
                                            </div>
                                            <span className="credits-price-val">-2 {t('credits')}</span>
                                        </div>
                                    )}
                                    {!isJioHidden && (
                                        <div className="credits-price-item">
                                            <div className="credits-price-service">
                                                <span className="credits-dot jio"></span>
                                                {t('tierJioTab')}
                                            </div>
                                            <span className="credits-price-val">-2 {t('credits')}</span>
                                        </div>
                                    )}
                                    {!isThreeMonthHidden && (
                                        <div className="credits-price-item">
                                            <div className="credits-price-service">
                                                <span className="credits-dot three-month"></span>
                                                {t('tierThreeMonthTab')}
                                            </div>
                                            <span className="credits-price-val">-{threeMonthCost} {t('credits')}</span>
                                        </div>
                                    )}
                                    {!isG3mHidden && (
                                        <div className="credits-price-item">
                                            <div className="credits-price-service">
                                                <span className="credits-dot three-month"></span>
                                                {t('tierG3mTab')}
                                            </div>
                                            <span className="credits-price-val">-{g3mCost} {t('credits')}</span>
                                        </div>
                                    )}
                                    {!isSheerIdHidden && (
                                        <div className="credits-price-item">
                                            <div className="credits-price-service">
                                                <span className="credits-dot sheerid"></span>
                                                {t('sheerIdVerify')}
                                            </div>
                                            <span className="credits-price-val">-{serviceStatus?.upixel?.sheeridCost !== undefined ? serviceStatus.upixel.sheeridCost : 3} {t('credits')}</span>
                                        </div>
                                    )}
                                    {showGptRechargeTab && (
                                        <>
                                            {!isGptHidden && (
                                                <div className="credits-price-item">
                                                    <div className="credits-price-service">
                                                        <span className="credits-dot gpt"></span>
                                                        {t('gptMonthly')}
                                                    </div>
                                                    <span className="credits-price-val">-3 {t('credits')}</span>
                                                </div>
                                            )}
                                            {!isGptTeamHidden && (
                                                <div className="credits-price-item">
                                                    <div className="credits-price-service">
                                                        <span className="credits-dot gpt"></span>
                                                        {t('gptTeamInviteRule')}
                                                    </div>
                                                    <span className="credits-price-val">-0.6 {t('credits')}</span>
                                                </div>
                                            )}
                                        </>
                                    )}
                                    <div className="credits-price-item invite">
                                        <div className="credits-price-service">
                                            <span className="credits-dot invite"></span>
                                            {t('inviteReward')}
                                        </div>
                                        <span className="credits-price-val positive">{t('inviteRewardVal')}</span>
                                    </div>
                                </div>
                                <p className="guide-note warn">{t('inviteNote')}</p>
                                <p className="guide-note" style={{ marginTop: '6px' }}>{t('creditsUniversal')}</p>
                            </div>
                        </div>

                        {/* Service Guide — conditional on tab and non-delisted services */}
                        {serviceTab === 'pixel' ? (
                            effectiveTutorialMode && (
                            <div className="guide-card guide-card-gemini">
                                <div className="guide-card-header">
                                    <div className="guide-card-title-group">
                                        <span className="guide-card-icon">
                                            {effectiveTutorialMode === 'sheerid' ? '🎓' : effectiveTutorialMode === 'threeMonth' ? '🗓️' : '📡'}
                                        </span>
                                        <h3>
                                            {effectiveTutorialMode === 'sheerid'
                                                ? t('geminiStudentServiceTitle')
                                                : effectiveTutorialMode === 'threeMonth'
                                                    ? t('threeMonthGuideTitle')
                                                    : t('geminiServiceTitle')}
                                        </h3>
                                    </div>
                                    {canSwitchTutorialMode && (
                                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                            {availableTutorialModes.map(modeKey => (
                                                <button
                                                    key={modeKey}
                                                    className="guide-mode-switch-btn"
                                                    type="button"
                                                    onClick={() => setGeminiTutorialMode(modeKey)}
                                                    style={effectiveTutorialMode === modeKey ? {
                                                        background: 'rgba(99, 102, 241, 0.16)',
                                                        borderColor: 'rgba(99, 102, 241, 0.45)',
                                                        fontWeight: 700,
                                                    } : { opacity: 0.75 }}
                                                >
                                                    {modeKey === 'sheerid'
                                                        ? t('sheerIdGuideTab')
                                                        : modeKey === 'threeMonth'
                                                            ? t('threeMonthGuideTab')
                                                            : t('pixelGuideTab')}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                                <div className="guide-card-body">
                                    {effectiveTutorialMode === 'sheerid' ? (
                                        /* Gemini Student SheerID 认证教程 (精简版) */
                                        <div className="sheerid-guide-container">
                                            <p className="guide-desc" dangerouslySetInnerHTML={{ __html: t('geminiStudentServiceDesc') }} />
                                            <ul className="guide-checklist sheerid-checklist">
                                                <li>
                                                    <span className="check-icon step-badge">1</span>
                                                    <span>
                                                        <strong>{t('guideSheerIdStep1Title')}</strong>
                                                        {t('guideSheerIdStep1Desc')}
                                                        <a
                                                            href={GEMINI_STUDENT_PORTAL_URL}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="sheerid-portal-btn"
                                                        >
                                                            {t('guideSheerIdPortalBtn')}
                                                        </a>
                                                    </span>
                                                </li>
                                                <li>
                                                    <span className="check-icon step-badge">2</span>
                                                    <span>
                                                        <strong>{t('guideSheerIdStep2Title')}</strong>
                                                        <span dangerouslySetInnerHTML={{ __html: t('guideSheerIdStep2Desc') }} />
                                                    </span>
                                                </li>
                                                <li>
                                                    <span className="check-icon step-badge">3</span>
                                                    <span>
                                                        <strong>{t('guideSheerIdStep3Title')}</strong>
                                                        <span dangerouslySetInnerHTML={{ __html: t('guideSheerIdStep3Desc') }} />
                                                    </span>
                                                </li>
                                                <li>
                                                    <span className="check-icon step-badge">4</span>
                                                    <span>
                                                        <strong>{t('guideSheerIdStep4Title')}</strong>
                                                        <span dangerouslySetInnerHTML={{ __html: t('guideSheerIdStep4Desc') }} />
                                                        <a
                                                            href={BIND_CARD_TUTORIAL_URL}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="sheerid-portal-btn"
                                                        >
                                                            {t('tutorialBindCardBtn')}
                                                        </a>
                                                    </span>
                                                </li>
                                            </ul>
                                            <div className="sheerid-guide-footer-tip">
                                                <span className="tip-icon">💡</span>
                                                <span className="tip-text">
                                                    <strong>{t('guideSheerIdTipTitle')}</strong>
                                                    {t('guideSheerIdTipDesc')}
                                                </span>
                                            </div>
                                        </div>
                                    ) : effectiveTutorialMode === 'threeMonth' ? (
                                        /* 3-Month 三个月订阅教程 */
                                        <div className="sheerid-guide-container">
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '8px', fontSize: '13px' }}>
                                                <strong>🔐 {t('threeMonth2faToolLabel')}</strong>
                                                <a
                                                    href="https://2fa.fun"
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="sheerid-portal-btn"
                                                >
                                                    https://2fa.fun ↗
                                                </a>
                                            </div>
                                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '12px', fontSize: '13px' }}>
                                                <strong>📖 {t('threeMonth2faGuideLabel')}</strong>
                                                <a
                                                    href="https://haodongxi.shop/blog/%E4%BB%80%E4%B9%88%E6%98%AF%E8%B0%B7%E6%AD%8C2FA%E4%B8%A4%E6%AD%A5%E9%AA%8C%E8%AF%81%E5%A6%82%E4%BD%95%E5%BC%80%E5%90%AF"
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="sheerid-portal-btn"
                                                >
                                                    {t('threeMonth2faGuideBtn')}
                                                </a>
                                            </div>

                                            <div style={{
                                                background: 'rgba(245, 158, 11, 0.08)',
                                                border: '1px solid rgba(245, 158, 11, 0.28)',
                                                borderRadius: '10px',
                                                padding: '10px 14px',
                                                marginBottom: '12px',
                                                fontSize: '13px',
                                            }}>
                                                <div style={{ fontWeight: 700, color: '#b45309', marginBottom: '6px' }}>
                                                    ⚠️ {t('threeMonthCheckTitle')}
                                                </div>
                                                <ul style={{ margin: 0, paddingLeft: '18px', lineHeight: 1.75, color: 'var(--text-primary)' }}>
                                                    <li>{t('threeMonthCheck1')}</li>
                                                    <li>{t('threeMonthCheck2')}</li>
                                                    <li>{t('threeMonthCheck3')}</li>
                                                </ul>
                                            </div>

                                            <div style={{
                                                background: 'rgba(14, 165, 233, 0.08)',
                                                border: '1px solid rgba(14, 165, 233, 0.25)',
                                                borderRadius: '8px',
                                                padding: '8px 12px',
                                                marginBottom: '12px',
                                                fontSize: '12.5px',
                                                color: '#0369a1',
                                            }}>
                                                💡 {t('threeMonthTestNote')}
                                            </div>

                                            <div style={{ fontWeight: 700, fontSize: '13px', marginBottom: '8px', color: 'var(--text-primary)' }}>
                                                {t('threeMonthStepsTitle')}
                                            </div>
                                            <ul className="guide-checklist sheerid-checklist">
                                                <li>
                                                    <span className="check-icon step-badge">1</span>
                                                    <span>{verifyTier === 'g3m' ? t('g3mHint') : t('threeMonthStep1')}</span>
                                                </li>
                                                <li>
                                                    <span className="check-icon step-badge">2</span>
                                                    <span>{t('threeMonthStep2')}</span>
                                                </li>
                                                <li>
                                                    <span className="check-icon step-badge">3</span>
                                                    <span>{t('threeMonthStep3')}</span>
                                                </li>
                                            </ul>

                                            <div style={{
                                                background: 'rgba(239, 68, 68, 0.08)',
                                                border: '1px solid rgba(239, 68, 68, 0.3)',
                                                borderRadius: '10px',
                                                padding: '10px 14px',
                                                marginTop: '10px',
                                                fontSize: '13px',
                                                color: '#dc2626',
                                                fontWeight: 600,
                                            }}>
                                                🚨 <strong>{t('threeMonthWarnTitle')}</strong>{t('threeMonthWarnDesc')}
                                            </div>
                                        </div>
                                    ) : (
                                        /* 原版 Pixel 验证教程 (完整保留) */
                                        <div className="pixel-guide-container">
                                            <p className="guide-desc" dangerouslySetInnerHTML={{ __html: t('geminiServiceDesc') }} />
                                            <p style={{
                                                background: 'rgba(239,68,68,0.08)', color: '#dc2626',
                                                border: '1px solid rgba(239,68,68,0.2)', borderRadius: '8px',
                                                padding: '8px 12px', fontSize: '12px', fontWeight: 500, marginBottom: '12px',
                                            }}>
                                                {t('commonErrorsWarning')}
                                                <a href="https://ocnklud9ghxt.feishu.cn/wiki/HVq2wiNPhiLX4FkctcDcftaFnHb"
                                                    target="_blank" rel="noopener noreferrer"
                                                    style={{
                                                        background: 'rgba(239,68,68,0.15)', color: '#dc2626',
                                                        border: '1px solid rgba(239,68,68,0.3)', borderRadius: '6px',
                                                        padding: '1px 8px', fontSize: '11px', fontWeight: 600,
                                                        textDecoration: 'none', marginLeft: '8px', verticalAlign: 'middle',
                                                    }}
                                                >{t('tutorialsAndErrors')} ▸</a>
                                            </p>
                                            <ul className="guide-checklist">
                                                <li>
                                                    <span className="check-icon required">🔐</span>
                                                    <span><strong>{t('guide2faTitle')}</strong>{t('guide2faDesc')}
                                                        <a href="https://ocnklud9ghxt.feishu.cn/wiki/LFCSweRWuiz5oxkgeNQc0htwn2d?from=from_copylink"
                                                            target="_blank" rel="noopener noreferrer"
                                                            style={{
                                                                background: 'rgba(99,102,241,0.1)', color: '#6366f1',
                                                                border: 'none', borderRadius: '6px', padding: '1px 8px',
                                                                fontSize: '11px', fontWeight: 600, textDecoration: 'none',
                                                                marginLeft: '6px', verticalAlign: 'middle',
                                                            }}
                                                        >{t('guide2faTutorial')}</a>
                                                    </span>
                                                </li>
                                                <li>
                                                    <span className="check-icon required">🌍</span>
                                                    <span>
                                                        <strong>{t('guideRegion')}</strong>{t('guideRegionDesc')}
                                                        <button
                                                            onClick={(e) => { e.preventDefault(); document.querySelector('.region-popover').classList.toggle('show'); document.querySelector('.region-backdrop').classList.toggle('show'); }}
                                                            style={{
                                                                background: 'rgba(99,102,241,0.1)', color: '#6366f1',
                                                                border: 'none', borderRadius: '6px', padding: '1px 8px',
                                                                fontSize: '11px', fontWeight: 600, cursor: 'pointer',
                                                                marginLeft: '6px', verticalAlign: 'middle',
                                                            }}
                                                        >{t('guideRegionBtn')}</button>
                                                        <div className="region-backdrop" onClick={() => { document.querySelector('.region-popover').classList.remove('show'); document.querySelector('.region-backdrop').classList.remove('show'); }} />
                                                        <div className="region-popover">
                                                            <div className="region-popover-title">
                                                                <span>{t('guideRegionTitle')}</span>
                                                                <small>{t('guideRegionCount')}</small>
                                                            </div>
                                                            <div className="region-tags-grid">
                                                                {['regionAustralia', 'regionAustria', 'regionBelgium', 'regionCanada', 'regionCzechia', 'regionDenmark', 'regionEstonia', 'regionFinland',
                                                                    'regionFrance', 'regionGermany', 'regionHungary', 'regionIndia', 'regionIreland', 'regionItaly', 'regionJapan', 'regionLatvia',
                                                                    'regionLithuania', 'regionMalaysia', 'regionMexico', 'regionNetherlands', 'regionNorway', 'regionPoland', 'regionPortugal', 'regionRomania',
                                                                    'regionSingapore', 'regionSlovakia', 'regionSlovenia', 'regionSpain', 'regionSweden', 'regionSwitzerland', 'regionTaiwan', 'regionUK', 'regionUS'
                                                                ].map((key, i) => (
                                                                    <span key={i} className="region-tag">{t(key)}</span>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    </span>
                                                </li>
                                                <li>
                                                    <span className="check-icon required">👨‍👩‍👦</span>
                                                    <span><strong>{t('guideFamily')}</strong>{t('guideFamilyDesc')}</span>
                                                </li>
                                                <li>
                                                    <span className="check-icon warn">💡</span>
                                                    <span><strong>{t('guideAccount')}</strong>{t('guideAccountDesc')}</span>
                                                </li>
                                                <li>
                                                    <span className="check-icon warn">🌐</span>
                                                    <span><strong>{t('guideBindCard')}</strong>{t('guideBindCardDesc')}
                                                        <a href={BIND_CARD_TUTORIAL_URL}
                                                            target="_blank" rel="noopener noreferrer"
                                                            style={{
                                                                background: 'rgba(99,102,241,0.1)', color: '#6366f1',
                                                                border: 'none', borderRadius: '6px', padding: '1px 8px',
                                                                fontSize: '11px', fontWeight: 600, textDecoration: 'none',
                                                                marginLeft: '6px', verticalAlign: 'middle',
                                                            }}
                                                        >{t('tutorialBindCardBtn')}</a>
                                                    </span>
                                                </li>
                                            </ul>
                                            <div className="guide-tier-info">
                                                {!isStdHidden && (
                                                    <div className="tier-item">
                                                        <span className="tier-badge normal">{t('tierNormal')}</span>
                                                        <span dangerouslySetInnerHTML={{ __html: t('tierNormalDesc') }} />
                                                        {showSubscriptionTool && (
                                                            <a href="/ghelper.html" target="_blank" rel="noopener noreferrer"
                                                                style={{
                                                                    background: 'rgba(99,102,241,0.1)', color: '#6366f1',
                                                                    border: 'none', borderRadius: '6px', padding: '1px 8px',
                                                                    fontSize: '11px', fontWeight: 600, textDecoration: 'none',
                                                                    marginLeft: '6px', verticalAlign: 'middle', whiteSpace: 'nowrap',
                                                                }}
                                                            >自行绑卡点击订阅工具 ▸</a>
                                                        )}
                                                    </div>
                                                )}
                                                {!isProHidden && (
                                                    <div className="tier-item">
                                                        <span className="tier-badge pro">{t('tierPro')}</span>
                                                        <span dangerouslySetInnerHTML={{ __html: t('tierProDesc') }} />
                                                    </div>
                                                )}
                                                {!isJioHidden && (
                                                    <div className="tier-item">
                                                        <span className="tier-badge jio">{t('tierJio')}</span>
                                                        <span dangerouslySetInnerHTML={{ __html: t('tierJioDesc') }} />
                                                    </div>
                                                )}
                                                {!isThreeMonthHidden && (
                                                    <div className="tier-item">
                                                        <span className="tier-badge three-month">{t('tierThreeMonth')}</span>
                                                        <span dangerouslySetInnerHTML={{ __html: t('tierThreeMonthDesc') }} />
                                                    </div>
                                                )}
                                                {!isG3mHidden && (
                                                    <div className="tier-item">
                                                        <span className="tier-badge three-month">{t('tierG3m')}</span>
                                                        <span dangerouslySetInnerHTML={{ __html: t('tierG3mDesc') }} />
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                            )
                        ) : (
                            !isGptHidden && (
                            <div className="guide-card guide-card-chatgpt">
                                <div className="guide-card-header">
                                    <span className="guide-card-icon">🤖</span>
                                    <h3>{t('gptServiceTitle')}</h3>
                                </div>
                                <div className="guide-card-body">
                                    <p className="guide-desc" dangerouslySetInnerHTML={{ __html: t('gptServiceDesc') }} />
                                    <ul className="guide-checklist">
                                        <li>
                                            <span className="check-icon success">✅</span>
                                            <span>{t('gptGuide1')}</span>
                                        </li>
                                        <li>
                                            <span className="check-icon success">✅</span>
                                            <span>{t('gptGuide2')}</span>
                                        </li>
                                        <li>
                                            <span className="check-icon success">✅</span>
                                            <span>{t('gptGuide3')}</span>
                                        </li>
                                    </ul>
                                </div>
                            </div>
                            )
                        )}
                    </div>
                )}

                {/* Main Verify Content */}
                <div className="verify-content">

                    {/* ===== PIXEL VERIFICATION ===== */}
                    {serviceTab === 'pixel' && (
                        <>
                            {/* Input Panel */}
                            <div className="panel input-panel card">
                                <div className="panel-header">
                                    <div className="panel-title">
                                        <span className="panel-icon">📡</span>
                                        <span>{verifyTier === 'g3m' ? t('tierG3mTab') : verifyTier === 'sheerid' ? t('panelTitleSheerId') : (verifyTier === 'threeMonth' ? t('panelTitleThreeMonth') : (verifyTier === 'jio' ? t('panelTitleJio') : (verifyTier === 'pro' ? t('panelTitlePro') : t('panelTitleStandard'))))}</span>
                                    </div>
                                </div>

                                <div className="panel-body">
                                    {/* Verify Tier Tabs */}
                                    <div className="tier-tabs">
                                        {!isStdHidden && (
                                            <button
                                                className={`tier-tab ${verifyTier === 'standard' ? 'active' : ''} ${serviceStatus?.upixel?.standardAvailable === false ? 'is-maint' : ''}`}
                                                onClick={() => {
                                                    const stdAvail = serviceStatus?.upixel?.standardAvailable !== false;
                                                    if (stdAvail) setVerifyTier('standard');
                                                }}
                                                disabled={serviceStatus?.upixel?.standardAvailable === false}
                                            >
                                                <span className="tier-cost">2 {t('credits')}</span>
                                                <span className="tier-tab-title">{t('tierStandardTab')}</span>
                                                {serviceStatus?.upixel?.standardAvailable === false && (
                                                    <span className="tier-maint-badge">{t('underMaintenance') || '维护中'}</span>
                                                )}
                                            </button>
                                        )}
                                        {!isProHidden && (
                                            <button
                                                className={`tier-tab tier-tab-pro ${verifyTier === 'pro' ? 'active' : ''} ${(serviceStatus?.upixel?.advancedAvailable === false || serviceStatus?.kpixel?.available === false) ? 'is-maint' : ''}`}
                                                onClick={() => {
                                                    const proAvail = serviceStatus?.upixel?.advancedAvailable !== false && serviceStatus?.kpixel?.available !== false;
                                                    if (proAvail) setVerifyTier('pro');
                                                }}
                                                disabled={serviceStatus?.upixel?.advancedAvailable === false || serviceStatus?.kpixel?.available === false}
                                            >
                                                <span className="tier-cost">2 {t('credits')}</span>
                                                <span className="tier-tab-title">{t('tierProTab')}</span>
                                                {(serviceStatus?.upixel?.advancedAvailable === false || serviceStatus?.kpixel?.available === false) && (
                                                    <span className="tier-maint-badge">{t('underMaintenance') || '维护中'}</span>
                                                )}
                                            </button>
                                        )}
                                        {!isJioHidden && (
                                            <button
                                                className={`tier-tab tier-tab-jio ${verifyTier === 'jio' ? 'active' : ''} ${serviceStatus?.upixel?.jioAvailable === false ? 'is-maint' : ''}`}
                                                onClick={() => {
                                                    const jioAvail = serviceStatus?.upixel?.jioAvailable !== false;
                                                    if (jioAvail) setVerifyTier('jio');
                                                }}
                                                disabled={serviceStatus?.upixel?.jioAvailable === false}
                                            >
                                                <span className="tier-cost">2 {t('credits')}</span>
                                                <span className="tier-tab-title">{t('tierJioTab')}</span>
                                                {serviceStatus?.upixel?.jioAvailable === false && (
                                                    <span className="tier-maint-badge">{t('underMaintenance') || '维护中'}</span>
                                                )}
                                            </button>
                                        )}
                                        {!isThreeMonthHidden && (
                                            <button
                                                className={`tier-tab tier-tab-three-month ${verifyTier === 'threeMonth' ? 'active' : ''} ${serviceStatus?.upixel?.threeMonthAvailable === false ? 'is-maint' : ''}`}
                                                onClick={() => {
                                                    const tmAvail = serviceStatus?.upixel?.threeMonthAvailable !== false;
                                                    if (tmAvail) setVerifyTier('threeMonth');
                                                }}
                                                disabled={serviceStatus?.upixel?.threeMonthAvailable === false}
                                            >
                                                <span className="tier-cost">{threeMonthCost} {t('credits')}</span>
                                                <span className="tier-tab-title">{t('tierThreeMonthTab')}</span>
                                                {serviceStatus?.upixel?.threeMonthAvailable === false && (
                                                    <span className="tier-maint-badge">{t('underMaintenance') || '维护中'}</span>
                                                )}
                                            </button>
                                        )}
                                        {!isG3mHidden && (
                                            <button
                                                className={`tier-tab tier-tab-three-month ${verifyTier === 'g3m' ? 'active' : ''} ${serviceStatus?.upixel?.g3mAvailable === false ? 'is-maint' : ''}`}
                                                onClick={() => {
                                                    const g3mAvail = serviceStatus?.upixel?.g3mAvailable !== false;
                                                    if (g3mAvail) setVerifyTier('g3m');
                                                }}
                                                disabled={serviceStatus?.upixel?.g3mAvailable === false}
                                            >
                                                <span className="tier-cost">{g3mCost} {t('credits')}</span>
                                                <span className="tier-tab-title">{t('tierG3mTab')}</span>
                                                {serviceStatus?.upixel?.g3mAvailable === false && (
                                                    <span className="tier-maint-badge">{t('underMaintenance') || '维护中'}</span>
                                                )}
                                            </button>
                                        )}
                                        {!isSheerIdHidden && (
                                            <button
                                                className={`tier-tab tier-tab-sheerid ${verifyTier === 'sheerid' ? 'active' : ''} ${serviceStatus?.upixel?.sheeridAvailable === false ? 'is-maint' : ''}`}
                                                onClick={() => {
                                                    const sheeridAvail = serviceStatus?.upixel?.sheeridAvailable !== false;
                                                    if (sheeridAvail) setVerifyTier('sheerid');
                                                }}
                                                disabled={serviceStatus?.upixel?.sheeridAvailable === false}
                                            >
                                                <span className="tier-cost">{serviceStatus?.upixel?.sheeridCost || 3} {t('credits')}</span>
                                                <span className="tier-tab-title">{t('tierSheerIdTab')}</span>
                                                {serviceStatus?.upixel?.sheeridAvailable === false && (
                                                    <span className="tier-maint-badge">{t('underMaintenance') || '维护中'}</span>
                                                )}
                                            </button>
                                        )}
                                    </div>

                                    {/* Submit Mode Tabs */}
                                    <div className="submit-mode-tabs">
                                        <button
                                            className={`submit-mode-tab ${submitMode === 'single' ? 'active' : ''}`}
                                            onClick={() => setSubmitMode('single')}
                                        >
                                            <span className="tab-icon-sm">📝</span> {t('singleSubmit')}
                                        </button>
                                        <button
                                            className={`submit-mode-tab ${submitMode === 'batch' ? 'active' : ''}`}
                                            onClick={() => setSubmitMode('batch')}
                                        >
                                            <span className="tab-icon-sm">📋</span> {t('batchSubmit')}
                                        </button>
                                    </div>

                                    {/* Single Mode */}
                                    {submitMode === 'single' && (
                                        <div className="single-input-form">
                                            {verifyTier === 'sheerid' ? (
                                                <div className="sheerid-input-card">
                                                    <div className="sheerid-label-bar">
                                                        <label className="pixel-input-label">
                                                            <span className="label-icon">🔗</span> {t('sheerIdUrlLabel')}
                                                        </label>
                                                        <span className="sheerid-status-pill">
                                                            <span className="sheerid-pill-dot" />
                                                            自动化验证
                                                        </span>
                                                    </div>
                                                    <div className="sheerid-input-box">
                                                        <input
                                                            type="text"
                                                            className="input pixel-field sheerid-field"
                                                            placeholder={t('sheerIdUrlPlaceholder')}
                                                            value={singleSheerIdUrl}
                                                            onChange={e => setSingleSheerIdUrl(e.target.value)}
                                                            disabled={verifyStatus === 'processing'}
                                                            autoComplete="off"
                                                        />
                                                        {singleSheerIdUrl && (
                                                            <button
                                                                type="button"
                                                                className="sheerid-clear-btn"
                                                                onClick={() => setSingleSheerIdUrl('')}
                                                                title="清空"
                                                            >✕</button>
                                                        )}
                                                    </div>
                                                    {(() => {
                                                        const vidMatch = singleSheerIdUrl.match(/verificationId=([a-fA-F0-9]{16,64})/i);
                                                        if (vidMatch) {
                                                            const vid = vidMatch[1];
                                                            return (
                                                                <div className="sheerid-feedback-row is-valid">
                                                                    <span className="feedback-icon">✓</span>
                                                                    <span>已识别验证 ID: <code>{vid.slice(0, 8)}...{vid.slice(-4)}</code></span>
                                                                </div>
                                                            );
                                                        }
                                                        if (singleSheerIdUrl.trim() && !singleSheerIdUrl.includes('verificationId=')) {
                                                            return (
                                                                <div className="sheerid-feedback-row is-warn">
                                                                    <span className="feedback-icon">⚠️</span>
                                                                    <span>提示：链接中未检测到 <code>verificationId=</code> 参数，请确认是否为最终验证页面</span>
                                                                </div>
                                                            );
                                                        }
                                                        return (
                                                            <div className="sheerid-feedback-row">
                                                                <span className="feedback-icon">💡</span>
                                                                <span>请粘贴包含 verificationId 参数的完整验证链接，提交后自动进入处理队列</span>
                                                            </div>
                                                        );
                                                    })()}
                                                </div>
                                            ) : (
                                                <>
                                                    <div className="pixel-input-group">
                                                        <label className="pixel-input-label">
                                                            <span className="label-icon">📧</span> {t('emailLabel')}
                                                        </label>
                                                        <input
                                                            type="email"
                                                            className={`input pixel-field${emailError ? ' field-error' : ''}`}
                                                            placeholder="user@gmail.com"
                                                            value={singleEmail}
                                                            onChange={e => {
                                                                setSingleEmail(e.target.value);
                                                                if (emailError) setEmailError('');
                                                            }}
                                                            disabled={verifyStatus === 'processing'}
                                                            autoComplete="off"
                                                        />
                                                        {emailError && (
                                                            <div className="field-error-msg">
                                                                <span className="error-icon">⚠️</span> {emailError}
                                                            </div>
                                                        )}
                                                    </div>
                                                    <div className="pixel-input-group">
                                                        <label className="pixel-input-label">
                                                            <span className="label-icon">🔒</span> {t('passwordLabel')}
                                                        </label>
                                                        <input
                                                            type="password"
                                                            className="input pixel-field"
                                                            placeholder="••••••••"
                                                            value={singlePassword}
                                                            onChange={e => setSinglePassword(e.target.value)}
                                                            disabled={verifyStatus === 'processing'}
                                                            autoComplete="one-time-code"
                                                        />
                                                    </div>
                                                    <div className="pixel-input-group">
                                                        <label className="pixel-input-label">
                                                            <span className="label-icon">🔑</span> {verifyTier === 'g3m' ? t('g3mHint') : t('totpLabel')}
                                                        </label>
                                                        <input
                                                            type="text"
                                                            className={`input pixel-field${totpError ? ' field-error' : ''}`}
                                                            placeholder="NDWFIIYJBXUGL2XTAUQBEYDDF77QNHZ4 (Base32)"
                                                            value={singleTotp}
                                                            onChange={e => {
                                                                setSingleTotp(e.target.value.toUpperCase());
                                                                if (totpError) setTotpError('');
                                                            }}
                                                            disabled={verifyStatus === 'processing'}
                                                            autoComplete="off"
                                                        />
                                                        {totpError && (
                                                            <div className="field-error-msg">
                                                                <span className="error-icon">⚠️</span> {totpError}
                                                            </div>
                                                        )}
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    )}

                                    {/* Batch Mode */}
                                    {submitMode === 'batch' && (
                                        <div className="batch-input-form">
                                            <textarea
                                                className="input textarea verify-input"
                                                placeholder={verifyTier === 'sheerid' ? t('sheerIdBatchPlaceholder') : t('batchPlaceholder')}
                                                value={batchInput}
                                                onChange={e => setBatchInput(e.target.value)}
                                                disabled={verifyStatus === 'processing'}
                                            />
                                            <div className="batch-count-hint">
                                                {t('batchRecognized')} <strong>{batchCount}</strong> {verifyTier === 'sheerid' ? t('sheerIdUnit') : t('accountUnit')}
                                            </div>
                                        </div>
                                    )}

                                    <div className="input-footer">
                                        <div className="input-info">
                                            <span className="id-count">
                                                {submitMode === 'single' ? `1 ${verifyTier === 'sheerid' ? t('sheerIdUnit') : t('accountUnit')}` : `${batchCount} ${verifyTier === 'sheerid' ? t('sheerIdUnit') : t('accountUnit')}`}
                                            </span>
                                            <span className="slots-info">{t('remaining')} {user ? `${typeof user.credits === 'number' ? user.credits.toFixed(1) : user.credits} ${t('credits')}` : t('notLoggedIn')}</span>
                                        </div>

                                        <div className="input-actions">
                                            <button
                                                className="btn btn-primary btn-lg"
                                                onClick={handleVerify}
                                                disabled={verifyStatus === 'processing' || isCurrentTierInMaint || !user || (user.credits || 0) < tierCost || (submitMode === 'single' ? (verifyTier === 'sheerid' ? !singleSheerIdUrl.trim() : (!singleEmail.trim() || !singlePassword.trim() || !singleTotp.trim())) : batchCount === 0)}
                                                style={isCurrentTierInMaint ? { opacity: 0.5, cursor: 'not-allowed' } : {}}
                                            >
                                                {verifyStatus === 'processing' ? (
                                                    <>
                                                        <span className="loading-spinner small"></span>
                                                        {t('submitting')}
                                                    </>
                                                ) : isCurrentTierInMaint ? (
                                                    t('underMaintenance') || '维护中'
                                                ) : (
                                                    t('submitVerify')
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Results Panel */}
                            <div className="panel results-panel card">
                                <div className="panel-header">
                                    <div className="panel-title">
                                        <span className="panel-icon">{showHistory ? '📜' : '📋'}</span>
                                        <span>{showHistory ? t('historyTitle') : t('verifyResults')}</span>
                                        <span className="result-count">({showHistory ? historyData.length : results.length})</span>
                                    </div>
                                    <div className="panel-actions">
                                        <button
                                            className={`btn btn-sm ${showHistory ? 'btn-primary' : 'btn-secondary'}`}
                                            onClick={() => {
                                                const next = !showHistory;
                                                setShowHistory(next);
                                                if (next) fetchUserHistory('pixel');
                                            }}
                                        >
                                            {showHistory ? t('backBtn') : t('historyBtn')}
                                        </button>
                                        {showHistory ? (
                                            <button className="btn btn-sm btn-secondary" onClick={clearHistory} disabled={historyData.length === 0}>
                                                {t('clearBtn')}
                                            </button>
                                        ) : (
                                            <button className="btn btn-sm btn-secondary" onClick={handleClear}>
                                                {t('clearBtn')}
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="panel-body">
                                    {showHistory ? (
                                        /* History View */
                                        historyData.length === 0 ? (
                                            <div className="empty-results">
                                                <div className="empty-icon">📜</div>
                                                <p>{t('noHistory')}</p>
                                                <p className="empty-hint">{t('noHistoryHint')}</p>
                                            </div>
                                        ) : (
                                            <div className="results-list" key="history-results-list">
                                                {historyData.map((item) => {
                                                    let displayStatus = item.status === 'pass' ? 'success' : item.status;
                                                    let displayMsg = item.message || '';
                                                    let displayUrl = item.url;
                                                    // Extract URL from message if not provided
                                                    if (!displayUrl) {
                                                        const urlMatch = displayMsg.match(/(https?:\/\/[^\s]+)/);
                                                        if (urlMatch) {
                                                            displayUrl = urlMatch[1];
                                                        }
                                                    }
                                                    // Strip URLs from message text
                                                    displayMsg = displayMsg.replace(/https?:\/\/[^\s]+/g, '').trim();
                                                    // Strip emoji prefixes
                                                    displayMsg = displayMsg.replace(/^[❌✅✓✕❗⚠️🔴🟢☑️☒🔄⏳◈💎⚡✨🔗\u200d\ufe0f\s]+/, '').trim();
                                                    // Strip channel prefixes like "KPixel 成功:", "VPixel 失败:", etc.
                                                    displayMsg = displayMsg.replace(/^[A-Za-z]*Pixel\s*(成功|失败)?[:：]?\s*/i, '').trim();
                                                    displayMsg = displayMsg.replace(/^Google One URL:?\s*/i, '').trim();
                                                    displayMsg = displayMsg.replace(/^获取成功(\s*[（(][^）)]*[）)])?[:：]?\s*/i, '').trim();
                                                    // Strip "失败:" / "成功:" prefix
                                                    displayMsg = displayMsg.replace(/^(失败|成功)[:：]\s*/i, '').trim();
                                                    // Strip "订阅成功:" / "订阅失败:" prefix
                                                    displayMsg = displayMsg.replace(/^订阅(成功|失败)[:：]?\s*/i, '').trim();
                                                    // Remove trailing colon
                                                    displayMsg = displayMsg.replace(/[:：]\s*$/, '').trim();
                                                    // Strip internal repair markers (admin-only info)
                                                    displayMsg = displayMsg.replace(/[（(]已修正[^）)]*[）)]/g, '').trim();
                                                    if (displayMsg.includes('Jio 优惠链接') || displayMsg.includes('Jio 服务提交失败') || displayMsg.includes('No available Jio link') || displayMsg.includes('JIO_FAILED')) {
                                                        displayMsg = '凭证库存不足';
                                                    }

                                                    const isSheerId = (item.via === 'pixel_sheerid' || item.tier === 'sheerid' || item.isSheerId || (item.email && item.email.startsWith('sheerid_')) || (displayUrl && displayUrl.includes('sheerid.com')) || (displayMsg && displayMsg.includes('SheerID')));

                                                    let sheerIdCode = '';
                                                    if (displayUrl) {
                                                        const m = displayUrl.match(/verificationId=([a-fA-F0-9]+)/i);
                                                        if (m) sheerIdCode = m[1].slice(0, 12);
                                                    }
                                                    if (!sheerIdCode && item.email && item.email.startsWith('sheerid_')) {
                                                        sheerIdCode = item.email.replace('sheerid_', '');
                                                    }

                                                    // Determine what to show as the primary line
                                                    const maskedEmail = maskEmail(item.email);
                                                    const primaryText = isSheerId
                                                        ? (displayStatus === 'failed'
                                                            ? (displayMsg || 'SheerID 认证未通过')
                                                            : displayStatus === 'processing'
                                                            ? (t('sheerIdProcessingTitle') || 'SheerID 认证中')
                                                            : (t('sheerIdSuccessTitle') || 'SheerID 认证成功'))
                                                        : (maskedEmail || (displayStatus === 'failed' ? (displayMsg || '验证失败') : '验证成功'));

                                                     const isGenericSuccess = /^(验证成功|订阅成功|获取成功|Subscription successful|Success)$/i.test(displayMsg);
                                                     const showSecondaryMsg = !isSheerId && maskedEmail && displayMsg && !(displayStatus === 'success' && isGenericSuccess);

                                                     return (
                                                     <div key={item.id} className={`result-item history ${displayStatus}${isSheerId ? ' sheerid-compact-result' : ''}`}>
                                                         <div className="result-status">
                                                             {displayStatus === 'success' ? (
                                                                 <span className="status-icon success" aria-label="成功">
                                                                     <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                                                         <polyline points="20 6 9 17 4 12"></polyline>
                                                                     </svg>
                                                                 </span>
                                                             ) : (
                                                                 <span className="status-icon failed" aria-label="失败">
                                                                     <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                                                         <line x1="18" y1="6" x2="6" y2="18"></line>
                                                                         <line x1="6" y1="6" x2="18" y2="18"></line>
                                                                     </svg>
                                                                 </span>
                                                             )}
                                                         </div>
                                                         <div className="result-info">
                                                             <div className={`result-main-row${isSheerId ? ' sheerid-result-main-row' : ''}`}>
                                                                 <span
                                                                     className="result-id"
                                                                     title="点击复制"
                                                                     onClick={(e) => handleCopyUrl(primaryText, e)}
                                                                     style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                                                                 >
                                                                     <span className="result-primary-text">{primaryText}</span>
                                                                 </span>
                                                             </div>
                                                             {((isSheerId && sheerIdCode) || showSecondaryMsg) && (
                                                                 <div className="result-sub-row">
                                                                     {isSheerId && sheerIdCode && (
                                                                         <button
                                                                             type="button"
                                                                             className="sheerid-code-pill"
                                                                             title="点击复制 ID"
                                                                             onClick={(e) => { e.stopPropagation(); handleCopyUrl(sheerIdCode, e); }}
                                                                         >
                                                                             <span className="sheerid-code-prefix">ID:</span>
                                                                             <span className="sheerid-code-val">#{sheerIdCode}</span>
                                                                             <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                                                                                 <rect x="8" y="8" width="12" height="12" rx="2" />
                                                                                 <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
                                                                             </svg>
                                                                         </button>
                                                                     )}
                                                                     {showSecondaryMsg && (
                                                                         <span className="result-message">{displayMsg}</span>
                                                                     )}
                                                                 </div>
                                                             )}
                                                             {displayStatus === 'success' && displayUrl && (
                                                                 <div className="result-url-row">
                                                                     <a
                                                                         href={displayUrl}
                                                                         target="_blank"
                                                                         rel="noopener noreferrer"
                                                                         className="result-url-link"
                                                                         title={`${displayUrl}\n(点击直接打开)`}
                                                                     >
                                                                         {isSheerId ? `🔗 ${formatDisplayUrl(displayUrl, 50)}` : displayUrl}
                                                                     </a>
                                                                     <button
                                                                         className={`copy-url-btn ${copiedUrl === displayUrl ? 'copied' : ''}`}
                                                                         onClick={(e) => handleCopyUrl(displayUrl, e)}
                                                                         title={copiedUrl === displayUrl ? (t('copied') || '已复制') : (t('copyLink') || '复制链接')}
                                                                         type="button"
                                                                     >
                                                                         {copiedUrl === displayUrl ? (
                                                                             <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                                                                 <polyline points="20 6 9 17 4 12"></polyline>
                                                                             </svg>
                                                                         ) : (
                                                                             <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                                                 <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                                                                                 <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                                                                             </svg>
                                                                         )}
                                                                     </button>
                                                                     {isSheerId && (
                                                                         <a
                                                                             href={displayUrl}
                                                                             target="_blank"
                                                                             rel="noopener noreferrer"
                                                                             className="copy-url-btn"
                                                                             title="在新标签页中打开"
                                                                             style={{ textDecoration: 'none' }}
                                                                         >
                                                                             <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                                                                 <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                                                                                 <polyline points="15 3 21 3 21 9"></polyline>
                                                                                 <line x1="21" y1="3" x2="14" y2="10"></line>
                                                                             </svg>
                                                                         </a>
                                                                     )}
                                                                 </div>
                                                             )}
                                                         </div>
                                                         <div className="result-meta">
                                                             <div className="result-meta-time">
                                                                 {item.elapsed > 0 && (
                                                                     <span className="result-elapsed">{item.elapsed}s</span>
                                                                 )}
                                                                 <span className="result-time">
                                                                     {item.timestamp ? new Date(item.timestamp).toLocaleString(lang === 'en' ? 'en-US' : 'zh-CN', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '-'}
                                                                 </span>
                                                             </div>
                                                         </div>
                                                     </div>
                                                 );
                                             })}
                                            </div>
                                        )
                                    ) : (
                                        /* Current Results View */
                                        results.length === 0 ? (
                                            <div className="empty-results">
                                                <div className="empty-icon">📭</div>
                                                <p>{t('noResultsMsg')}</p>
                                                <p className="empty-hint">{t('noResultsHintAlt')}</p>
                                            </div>
                                        ) : (
                                            <div className="results-list" key="active-results-list">
                                                {results.map((result) => {
                                                    const isSheerId = (result.tier === 'sheerid' || result.isSheerId || result.via === 'pixel_sheerid' || (result.email && result.email.startsWith('sheerid_')) || (result.url && result.url.includes('sheerid.com')) || (result.message && result.message.includes('SheerID')));

                                                    let sheerIdCode = '';
                                                    if (result.url) {
                                                        const m = result.url.match(/verificationId=([a-fA-F0-9]+)/i);
                                                        if (m) sheerIdCode = m[1].slice(0, 12);
                                                    }
                                                    if (!sheerIdCode && result.email && result.email.startsWith('sheerid_')) {
                                                        sheerIdCode = result.email.replace('sheerid_', '');
                                                    }

                                                    const sheerIdTitle = result.status === 'failed'
                                                        ? (result.message?.replace(/^[❌✅✓✕❗⚠️🔴🟢☑️☒🔄⏳◈💎⚡✨🔗\u200d\ufe0f\s]+/, '') || t('verifyFailed') || 'SheerID 认证未通过')
                                                        : result.status === 'processing'
                                                        ? (t('sheerIdProcessingTitle') || 'SheerID 认证中')
                                                        : (t('sheerIdSuccessTitle') || 'SheerID 认证成功');

                                                    return (
                                                    <div key={result.id} ref={el => { if (el) resultItemRefs.current[result.id] = el; }} className={`result-item ${result.status}${isSheerId ? ' sheerid-compact-result' : ''}`}>
                                                        <div className="result-status">
                                                            {result.status === 'processing' && (() => {
                                                                const pct = visualProgress[result.id] ?? (result.totalStages > 0 ? Math.min(Math.round((result.stage / result.totalStages) * 100), 99) : 0);
                                                                const isQueued = isQueuedJob(result);
                                                                return isQueued ? (
                                                                    <div className="progress-ring indeterminate">
                                                                        <svg viewBox="0 0 36 36" className="progress-ring-svg">
                                                                            <circle className="progress-ring-bg" cx="18" cy="18" r="15.5" />
                                                                            <circle className="progress-ring-fill" cx="18" cy="18" r="15.5" />
                                                                        </svg>
                                                                    </div>
                                                                ) : (
                                                                    <div className="progress-ring">
                                                                        <svg viewBox="0 0 36 36" className="progress-ring-svg">
                                                                            <circle className="progress-ring-bg" cx="18" cy="18" r="15.5" />
                                                                            <circle className="progress-ring-fill" cx="18" cy="18" r="15.5"
                                                                                style={{ strokeDasharray: `${pct} 100` }} />
                                                                        </svg>
                                                                        <span className="progress-ring-text">{pct}</span>
                                                                    </div>
                                                                );
                                                            })()}
                                                            {result.status === 'success' && (
                                                                <span className="status-icon success" aria-label="成功">
                                                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                                                        <polyline points="20 6 9 17 4 12"></polyline>
                                                                    </svg>
                                                                </span>
                                                            )}
                                                            {result.status === 'failed' && (
                                                                <span className="status-icon failed" aria-label="失败">
                                                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                                                        <line x1="18" y1="6" x2="6" y2="18"></line>
                                                                        <line x1="6" y1="6" x2="18" y2="18"></line>
                                                                    </svg>
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="result-info">
                                                            <div className={`result-main-row${isSheerId ? ' sheerid-result-main-row' : ''}`}>
                                                                <span
                                                                    className="result-id"
                                                                    title="点击复制"
                                                                    onClick={(e) => handleCopyUrl(isSheerId ? sheerIdTitle : result.email, e)}
                                                                    style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                                                                >
                                                                    <span className="result-primary-text">{isSheerId ? sheerIdTitle : maskEmail(result.email)}</span>
                                                                </span>
                                                            </div>
                                                            {((isSheerId && sheerIdCode) || result.status === 'processing' || (result.status !== 'processing' && !isSheerId && !result.url)) && (
                                                                <div className="result-sub-row">
                                                                    {isSheerId && sheerIdCode && (
                                                                        <button
                                                                            type="button"
                                                                            className="sheerid-code-pill"
                                                                            title="点击复制 ID"
                                                                            onClick={(e) => { e.stopPropagation(); handleCopyUrl(sheerIdCode, e); }}
                                                                        >
                                                                            <span className="sheerid-code-prefix">ID:</span>
                                                                            <span className="sheerid-code-val">#{sheerIdCode}</span>
                                                                            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                                                                                <rect x="8" y="8" width="12" height="12" rx="2" />
                                                                                <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" />
                                                                            </svg>
                                                                        </button>
                                                                    )}
                                                                    {result.status === 'processing' && (
                                                                        isQueuedJob(result) ? (
                                                                            <QueueDetails job={result} lang={lang} />
                                                                        ) : result.totalStages > 0 ? (() => {
                                                                            const pct = visualProgress[result.id] ?? Math.min(Math.round((result.stage / result.totalStages) * 100), 99);
                                                                            return (
                                                                                <div className="progress-bar-container">
                                                                                    <div className="progress-bar-track">
                                                                                        <div className="progress-bar-fill" style={{ width: `${pct}%` }} />
                                                                                    </div>
                                                                                    <span className="progress-bar-label">{pct}%</span>
                                                                                </div>
                                                                            );
                                                                        })() : (() => {
                                                                            const raw = (result.message || t('processingMsg')).replace(/^[❌✅✓✕❗⚠️🔴🟢☑️☒🔄⏳◈💎⚡✨🔗\u200d\ufe0f\s]+/, '').trim();
                                                                            let displayMsg = raw;
                                                                            if (raw.includes('自动化核验') || (raw.includes('SheerID') && (raw.includes('自动') || raw.includes('对接')))) {
                                                                                displayMsg = '已提交，正在自动对接处理...';
                                                                            } else if (raw.includes('等待人工处理')) {
                                                                                displayMsg = '已提交，等待处理中...';
                                                                            } else if (raw.includes('等待 SheerID 审核')) {
                                                                                displayMsg = '已提交，等待审核中...';
                                                                            } else if (raw.includes('等待设备处理')) {
                                                                                displayMsg = '已提交，等待设备处理...';
                                                                            } else if (raw.startsWith('已提交') && raw.length > 16) {
                                                                                displayMsg = '已提交，正在处理中...';
                                                                            }
                                                                            return displayMsg ? (
                                                                                <span
                                                                                    className="result-message"
                                                                                    title={raw !== displayMsg ? raw : undefined}
                                                                                >
                                                                                    {displayMsg}
                                                                                </span>
                                                                            ) : null;
                                                                        })()
                                                                    )}
                                                                    {result.status !== 'processing' && !isSheerId && !result.url && (() => {
                                                                        let msg = (result.message || (result.status === 'success' ? t('verifySuccess') : t('verifyFailed')));
                                                                        msg = msg.replace(/^[❌✅✓✕❗⚠️🔴🟢☑️☒🔄⏳◈💎⚡✨🔗\u200d\ufe0f\s]+/, '');
                                                                        msg = msg.replace(/^获取成功(\s*[（(][^）)]*[）)])?[:：]?\s*/i, '').trim();
                                                                        msg = msg.replace(/^(失败|成功)[:：]\s*/i, '').trim();
                                                                        msg = msg.replace(/^订阅(成功|失败)[:：]?\s*/i, '').trim();
                                                                        msg = msg.replace(/[（(]已修正[^）)]*[）)]/g, '').trim();
                                                                        if (msg.includes('Jio 优惠链接') || msg.includes('Jio 服务提交失败') || msg.includes('No available Jio link') || msg.includes('JIO_FAILED')) {
                                                                            msg = '凭证库存不足';
                                                                        }
                                                                        const isGeneric = /^(验证成功|订阅成功|获取成功|Subscription successful|Success)$/i.test(msg);
                                                                        if (result.status === 'success' && isGeneric) msg = t('verifySuccess');
                                                                        return msg ? <span className="result-message">{msg}</span> : null;
                                                                    })()}
                                                                </div>
                                                            )}
                                                            {result.status === 'success' && result.url && (
                                                                <div className="result-url-row">
                                                                    <a
                                                                        href={result.url}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        className="result-url-link"
                                                                        title={`${result.url}\n(点击直接打开)`}
                                                                    >
                                                                        {isSheerId ? `🔗 ${formatDisplayUrl(result.url, 50)}` : result.url}
                                                                    </a>
                                                                    <button
                                                                        className={`copy-url-btn ${copiedUrl === result.url ? 'copied' : ''}`}
                                                                        onClick={(e) => handleCopyUrl(result.url, e)}
                                                                        title={copiedUrl === result.url ? (t('copied') || '已复制') : (t('copyLink') || '复制链接')}
                                                                        type="button"
                                                                    >
                                                                        {copiedUrl === result.url ? (
                                                                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                                                                <polyline points="20 6 9 17 4 12"></polyline>
                                                                            </svg>
                                                                        ) : (
                                                                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                                                <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                                                                                <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                                                                            </svg>
                                                                        )}
                                                                    </button>
                                                                    {isSheerId && (
                                                                        <a
                                                                            href={result.url}
                                                                            target="_blank"
                                                                            rel="noopener noreferrer"
                                                                            className="copy-url-btn"
                                                                            title="在新标签页中打开"
                                                                            style={{ textDecoration: 'none' }}
                                                                        >
                                                                            <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                                                                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
                                                                                <polyline points="15 3 21 3 21 9"></polyline>
                                                                                <line x1="21" y1="3" x2="14" y2="10"></line>
                                                                            </svg>
                                                                        </a>
                                                                    )}
                                                                </div>
                                                            )}
                                                        </div>
                                                        <div className="result-meta">
                                                            {result.status === 'failed' && result.accountData && (
                                                                <button
                                                                    className="btn-resubmit"
                                                                    onClick={() => handleResubmit(result)}
                                                                >
                                                                    <svg className="icon-resubmit" width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round">
                                                                        <polyline points="23 4 23 10 17 10"></polyline>
                                                                        <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"></path>
                                                                    </svg>
                                                                    <span>{t('resubmitBtn')}</span>
                                                                </button>
                                                            )}
                                                            {result.status === 'processing' && (
                                                                canCancelPixelJob(result) ? (
                                                                    <button
                                                                        className="cancel-job-btn"
                                                                        onClick={() => handleCancelJob(result.jobId, result.id)}
                                                                        disabled={cancellingJobs.has(result.jobId)}
                                                                        title={t('cancelJob')}
                                                                    >
                                                                        {cancellingJobs.has(result.jobId) ? t('cancelling') : t('cancelJob')}
                                                                    </button>
                                                                ) : (
                                                                    <span className="processing-badge">
                                                                        <span className="pulse-dot" />
                                                                        <span>{result.stage && result.totalStages > 1 ? `${t('stageStep') || '步骤'} ${result.stage}/${result.totalStages}` : (t('processingBadge') || '认证中')}</span>
                                                                    </span>
                                                                )
                                                            )}
                                                            <div className="result-meta-time">
                                                                {result.elapsed > 0 && (
                                                                    <span className="result-elapsed">{result.elapsed}s</span>
                                                                )}
                                                                <span className="result-time">{formatTime(result.timestamp)}</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                            </div>
                                        )
                                    )}
                                </div>
                            </div>
                        </>
                    )}

                    {/* ===== GPT RECHARGE ===== */}
                    {serviceTab === 'gpt' && (
                        <>
                            {/* GPT Input Panel */}
                            <div className="panel input-panel card">
                                <div className="panel-header">
                                    <div className="panel-title">
                                        <span className="panel-icon">🤖</span>
                                        <span>{gptMode === 'team' ? t('gptTeamPanelTitle') : t('gptPanelTitle')}</span>
                                    </div>
                                    <span className="gpt-cost-badge">{gptMode === 'team' ? t('gptTeamCostBadge') : t('gptCostBadge')}</span>
                                </div>
                                <div className="panel-body">
                                    <div className="gpt-panel-body-inner">
                                        <div className="gpt-mode-tabs">
                                            <button
                                                className={`gpt-mode-tab ${gptMode === 'plus' ? 'active' : ''}`}
                                                onClick={() => {
                                                    setGptMode('plus');
                                                    setGptSuccess(false);
                                                    setGptResultMsg('');
                                                    setGptError('');
                                                }}
                                            >
                                                {t('gptModePlus')}
                                            </button>
                                            <button
                                                className={`gpt-mode-tab ${gptMode === 'team' ? 'active' : ''}`}
                                                onClick={() => {
                                                    if (serviceStatus?.gpt_team?.available === false) return;
                                                    setGptMode('team');
                                                    setGptSuccess(false);
                                                    setGptResultMsg('');
                                                    setGptError('');
                                                }}
                                                style={serviceStatus?.gpt_team?.available === false ? { opacity: 0.5, cursor: 'not-allowed' } : {}}
                                            >
                                                {t('gptModeTeam')}
                                                {serviceStatus?.gpt_team?.available === false && (
                                                    <span style={{ display: 'block', fontSize: '11px', color: '#dc2626', fontWeight: 600 }}>{t('maintenance')}</span>
                                                )}
                                            </button>
                                        </div>

                                        {gptMode === 'plus' && !gptEmail && !gptSuccess && (
                                            <div className="gpt-session-section">
                                                <div className="gpt-session-header">
                                                    <div className="gpt-session-title">
                                                        <span>📋</span>
                                                        <span>{t('gptPasteSession')}</span>
                                                    </div>
                                                    <a
                                                        href="https://chatgpt.com/api/auth/session"
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        className="gpt-get-session-btn"
                                                    >
                                                        {t('gptGetSession')}
                                                    </a>
                                                </div>
                                                <div className="gpt-session-help">
                                                    <span className="gpt-help-num">①</span> {t('gptHelp1')}
                                                    <span className="gpt-help-sep">→</span>
                                                    <span className="gpt-help-num">②</span> {t('gptHelp2')}
                                                    <span className="gpt-help-sep">→</span>
                                                    <span className="gpt-help-num">③</span> {t('gptHelp3')}
                                                </div>
                                                <textarea
                                                    className="gpt-session-textarea"
                                                    placeholder='{"user":{"id":"...","name":"...","email":"..."},...}'
                                                    value={gptSession}
                                                    onChange={e => {
                                                        const val = e.target.value;
                                                        setGptSession(val);
                                                        setGptSessionError(false);
                                                        setGptEmail('');
                                                        if (val.trim()) {
                                                            try {
                                                                const parsed = JSON.parse(val);
                                                                if (parsed?.user?.email) {
                                                                    setGptEmail(parsed.user.email);
                                                                } else if (parsed?.user?.name) {
                                                                    setGptEmail(parsed.user.name);
                                                                } else {
                                                                    setGptSessionError(true);
                                                                }
                                                            } catch {
                                                                setGptSessionError(true);
                                                            }
                                                        }
                                                    }}
                                                    disabled={gptRecharging}
                                                />
                                                {gptSessionError && (
                                                    <div className="gpt-parse-error">
                                                        <span>⚠️</span> {t('gptParseError')}
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {gptMode === 'plus' && gptEmail && !gptSuccess && (
                                            <div className="gpt-account-card">
                                                <div className="gpt-account-avatar">
                                                    {gptEmail.charAt(0).toUpperCase()}
                                                </div>
                                                <div className="gpt-account-info">
                                                    <div className="gpt-account-label">{t('gptAccountLinked')}</div>
                                                    <div className="gpt-account-email">{gptEmail}</div>
                                                </div>
                                                <button
                                                    className="gpt-account-change"
                                                    onClick={() => { setGptSession(''); setGptEmail(''); setGptSessionError(false); }}
                                                    disabled={gptRecharging}
                                                >
                                                    {t('gptChangeAccount')}
                                                </button>
                                            </div>
                                        )}

                                        {gptMode === 'team' && !gptSuccess && (
                                            <div className="gpt-team-invite-section">
                                                <div className="gpt-session-title">
                                                    <span>✉️</span>
                                                    <span>{t('gptTeamInviteEmail')}</span>
                                                </div>
                                                <input
                                                    type="email"
                                                    className="gpt-team-email-input"
                                                    placeholder={t('gptTeamInvitePlaceholder')}
                                                    value={gptInviteEmail}
                                                    onChange={e => {
                                                        setGptInviteEmail(e.target.value);
                                                        setGptError('');
                                                    }}
                                                    disabled={gptRecharging}
                                                />
                                                <div className="gpt-team-invite-note">
                                                    {t('gptTeamInviteNote')}
                                                </div>
                                            </div>
                                        )}

                                        {/* Error Messages */}
                                        {gptError && (
                                            <div className="gpt-error-msg">
                                                <span>❌</span> {gptError}
                                            </div>
                                        )}

                                        {/* Recharge Button */}
                                        {!gptSuccess && (
                                            <button
                                                className="gpt-recharge-btn"
                                                disabled={
                                                    !(gptMode === 'team' ? gptInviteEmail.trim() : gptEmail) ||
                                                    !user ||
                                                    gptRecharging ||
                                                    (user?.credits || 0) < gptCurrentCost
                                                }
                                                onClick={async () => {
                                                    setGptRecharging(true);
                                                    gptRechargingRef.current = true;
                                                    setGptWaitMsg('');
                                                    setGptError('');
                                                    setGptResultMsg('');
                                                    const token = getToken();
                                                    try {
                                                        const parseApiResponse = async (res) => {
                                                            const text = await res.text();
                                                            try {
                                                                return text ? JSON.parse(text) : {};
                                                            } catch {
                                                                return { detail: text || `HTTP ${res.status}` };
                                                            }
                                                        };

                                                        if (gptMode === 'team') {
                                                            const inviteRes = await fetch(`${API_BASE}/api/gpt/team-invite`, {
                                                                method: 'POST',
                                                                headers: {
                                                                    'Content-Type': 'application/json',
                                                                    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
                                                                },
                                                                body: JSON.stringify({ email: gptInviteEmail.trim() }),
                                                            });
                                                            const inviteData = await parseApiResponse(inviteRes);
                                                            if (inviteRes.ok && inviteData.success) {
                                                                setGptSuccess(true);
                                                                setGptResultMsg(inviteData.message || t('gptTeamInviteSuccess'));
                                                                await refreshUser();
                                                                fetchUserHistory('gpt');
                                                            } else {
                                                                setGptError(sanitizeError(inviteData.detail || inviteData.error) || t('gptTeamInviteFailed'));
                                                            }
                                                        } else {
                                                            const exRes = await fetch(`${API_BASE}/api/gpt/exchange`, {
                                                                method: 'POST',
                                                                headers: {
                                                                    'Content-Type': 'application/json',
                                                                    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
                                                                },
                                                                body: JSON.stringify({}),
                                                            });
                                                            const exData = await parseApiResponse(exRes);
                                                            if (!exRes.ok || !exData.success) {
                                                                setGptError(sanitizeError(exData.detail) || t('gptCardExchangeFailed'));
                                                                setGptRecharging(false);
                                                                gptRechargingRef.current = false;
                                                                setGptWaitMsg('');
                                                                return;
                                                            }
                                                            setGptCardKey(exData.card_key);
                                                            setGptChannel(exData.channel || 'sbs');
                                                            const reRes = await fetch(`${API_BASE}/api/gpt/recharge`, {
                                                                method: 'POST',
                                                                headers: {
                                                                    'Content-Type': 'application/json',
                                                                    ...(token ? { 'Authorization': `Bearer ${token}` } : {})
                                                                },
                                                                body: JSON.stringify({
                                                                    card_key: exData.card_key,
                                                                    account: gptSession,
                                                                    email: gptEmail,
                                                                    channel: exData.channel || 'sbs',
                                                                }),
                                                            });
                                                            const reData = await parseApiResponse(reRes);
                                                            if (reRes.ok && reData.success) {
                                                                setGptSuccess(true);
                                                                setGptResultMsg(t('gptRechargeSuccess'));
                                                                await refreshUser();
                                                                fetchUserHistory('gpt');
                                                            } else {
                                                                setGptError(sanitizeError(reData.detail) || t('gptRechargeFailed'));
                                                                await refreshUser();
                                                            }
                                                        }
                                                    } catch (e) {
                                                        setGptError(sanitizeError(e.message));
                                                        await refreshUser();
                                                    } finally {
                                                        setGptRecharging(false);
                                                        gptRechargingRef.current = false;
                                                        setGptWaitMsg('');
                                                    }
                                                }}
                                            >
                                                {gptRecharging ? (
                                                    <><span className="loading-spinner small"></span> {gptMode === 'team' ? t('gptTeamInviting') : t('gptRecharging')}</>
                                                ) : (
                                                    <>{gptMode === 'team' ? t('gptTeamStartInvite') : t('gptStartRecharge')}</>
                                                )}
                                            </button>
                                        )}

                                        {/* Insufficient points warning */}
                                        {user && (user.credits || 0) < gptCurrentCost && !gptSuccess && (
                                            <div className="gpt-error-msg">
                                                <span>⚠️</span> {(gptMode === 'team' ? t('gptTeamInsufficientCredits') : t('gptInsufficientCredits')).replace('{credits}', user.credits || 0)}
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>

                            {/* GPT Results Panel */}
                            <div className="panel results-panel card">
                                <div className="panel-header">
                                    <div className="panel-title">
                                        <span className="panel-icon">{showGptHistory ? '📜' : '📋'}</span>
                                        <span>{showGptHistory ? (gptMode === 'team' ? t('gptTeamPanelHistoryTitle') : t('gptPanelHistoryTitle')) : (gptMode === 'team' ? t('gptTeamPanelTitle') : t('gptPanelTitle'))}</span>
                                        <span className="result-count">
                                            ({showGptHistory
                                                ? gptHistoryData.filter(h => gptMode === 'plus' ? (h.subtype === 'plus' || (!h.subtype && h.via !== 'gpt_team')) : (h.subtype === 'team' || h.via === 'gpt_team')).length
                                                : (gptRecharging || gptSuccess || gptResultMsg ? 1 : 0)})
                                        </span>
                                    </div>
                                    <div className="panel-actions">
                                        <button
                                            className={`btn btn-sm ${showGptHistory ? 'btn-primary' : 'btn-secondary'}`}
                                            onClick={() => {
                                                const next = !showGptHistory;
                                                setShowGptHistory(next);
                                                if (next) fetchUserHistory('gpt');
                                            }}
                                        >
                                            {showGptHistory ? t('backBtn') : t('historyBtn')}
                                        </button>
                                        {showGptHistory ? (
                                            <button className="btn btn-sm btn-secondary" onClick={clearGptHistory}
                                                disabled={gptHistoryData.filter(h => gptMode === 'plus' ? (h.subtype === 'plus' || (!h.subtype && h.via !== 'gpt_team')) : (h.subtype === 'team' || h.via === 'gpt_team')).length === 0}>
                                                {t('clearBtn')}
                                            </button>
                                        ) : (
                                            <button className="btn btn-sm btn-secondary" onClick={() => {
                                                setGptSession(''); setGptEmail(''); setGptInviteEmail('');
                                                setGptSuccess(false); setGptResultMsg(''); setGptError(''); setGptCardKey('');
                                            }}>
                                                {t('clearBtn')}
                                            </button>
                                        )}
                                    </div>
                                </div>
                                <div className="panel-body">
                                    {showGptHistory ? (
                                        /* History View — filtered by tab */
                                        (() => {
                                            const filtered = gptHistoryData.filter(h =>
                                                gptMode === 'plus'
                                                    ? (h.subtype === 'plus' || (!h.subtype && h.via !== 'gpt_team'))
                                                    : (h.subtype === 'team' || h.via === 'gpt_team')
                                            );
                                            return filtered.length === 0 ? (
                                                <div className="empty-results">
                                                    <div className="empty-icon">📜</div>
                                                    <p>{t('gptNoHistory')}</p>
                                                    <p className="empty-hint">{t('gptNoHistoryHint')}</p>
                                                </div>
                                            ) : (
                                                <div className="results-list">
                                                    {filtered.map((item) => {
                                                        const displayStatus = item.status === 'pass' || item.status === 'success' ? 'success' : 'failed';
                                                        let displayMsg = (item.message || '').replace(/^[❌✅✓✕❗⚠️🔴🟢☑️\s]+/, '').trim();
                                                        const isGenericSuccess = /^(充值成功|Plus\s*充值成功|ChatGPT\s*(Plus\s*)?充值成功|Team\s*邀请成功|邀请成功|Recharge successful|Success)$/i.test(displayMsg);
                                                        const showMsg = displayMsg && !(displayStatus === 'success' && isGenericSuccess);
                                                        return (
                                                            <div key={item.id} className={`result-item history ${displayStatus}`}>
                                                                <div className="result-status">
                                                                    {displayStatus === 'success' ? (
                                                                        <span className="status-icon success" aria-label="成功">
                                                                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                                                                <polyline points="20 6 9 17 4 12"></polyline>
                                                                            </svg>
                                                                        </span>
                                                                    ) : (
                                                                        <span className="status-icon failed" aria-label="失败">
                                                                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                                                                                <line x1="18" y1="6" x2="6" y2="18"></line>
                                                                                <line x1="6" y1="6" x2="18" y2="18"></line>
                                                                            </svg>
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <div className="result-info">
                                                                    <div className="result-main-row">
                                                                        <span className="result-id">{item.email || 'ChatGPT'}</span>
                                                                    </div>
                                                                    {showMsg && <span className="result-message">{displayMsg}</span>}
                                                                    {!showMsg && displayStatus !== 'success' && <span className="result-message">{t('rechargeFailed')}</span>}
                                                                </div>
                                                                <div className="result-meta">
                                                                    <div className="result-meta-time">
                                                                        <span className="result-time">{formatTime(item.timestamp)}</span>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            );
                                        })()
                                    ) : (
                                        /* Current Result View */
                                        <>
                                            {!gptSuccess && !gptRecharging && !gptResultMsg && (
                                                <div className="empty-results">
                                                    <div className="empty-icon">📭</div>
                                                    <p>{gptMode === 'team' ? t('gptTeamResultHint') : t('gptResultHint')}</p>
                                                    <p className="empty-hint">{gptMode === 'team' ? t('gptTeamResultNote') : t('gptResultNote')}</p>
                                                </div>
                                            )}
                                            {gptRecharging && (
                                                <div style={{ textAlign: 'center', padding: '32px' }}>
                                                    <span className="loading-spinner"></span>
                                                    <p style={{ marginTop: '16px', color: 'var(--text-secondary)' }}>
                                                        {gptMode === 'team' ? t('gptTeamInvitingMsg') : (gptWaitMsg || t('gptRechargingMsg'))}
                                                    </p>
                                                    {gptWaitMsg && gptMode === 'plus' && (
                                                        <p style={{ marginTop: '6px', fontSize: '12px', color: 'var(--text-tertiary)' }}>{t('gptRechargeWaitNote')}</p>
                                                    )}
                                                </div>
                                            )}
                                            {gptSuccess && (
                                                <div style={{ textAlign: 'center', padding: '24px' }}>
                                                    <div style={{ fontSize: '48px', marginBottom: '12px' }}>🎉</div>
                                                    <h3 style={{ color: '#059669', marginBottom: '8px' }}>{gptMode === 'team' ? t('gptTeamSuccessTitle') : t('gptSuccessTitle')}</h3>
                                                    <p style={{ color: 'var(--text-secondary)' }} dangerouslySetInnerHTML={{ __html: (gptMode === 'team' ? t('gptTeamSuccessDesc') : t('gptSuccessDesc')).replace('{email}', gptCurrentTargetEmail) }} />
                                                    <button
                                                        className="btn btn-primary"
                                                        style={{ marginTop: '16px' }}
                                                        onClick={() => {
                                                            setGptSession(''); setGptEmail(''); setGptInviteEmail('');
                                                            setGptSuccess(false); setGptResultMsg(''); setGptError(''); setGptCardKey('');
                                                        }}
                                                    >
                                                        {t('gptContinue')}
                                                    </button>
                                                </div>
                                            )}
                                        </>
                                    )}
                                </div>
                            </div>
                        </>
                    )}
                    {/* Credits Action Buttons (shared across tabs) */}
                    <div className="credits-actions-row">
                        <button
                            className="credits-action-btn redeem"
                            onClick={() => setShowCdkInput(!showCdkInput)}
                        >
                            <span className="credits-action-icon">🎁</span>
                            <span>{t('redeemCredits')}</span>
                        </button>
                        <a
                            href="https://haodongxi.shop"
                            className="credits-action-btn purchase"
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            <span className="credits-action-icon">🛒</span>
                            <span>{t('purchaseCredits')}</span>
                        </a>
                    </div>

                    {/* CDK Redeem Card */}
                    {showCdkInput && (
                        <div className="cdk-redeem-card">
                            <div className="cdk-redeem-header">
                                <div className="cdk-redeem-glow"></div>
                                <span className="cdk-redeem-icon">🎫</span>
                                <div className="cdk-redeem-title-group">
                                    <span className="cdk-redeem-title">{t('cdkRedeemTitle')}</span>
                                    <span className="cdk-redeem-subtitle">{t('cdkRedeemSubtitle')}</span>
                                </div>
                            </div>
                            <div className="cdk-redeem-body">
                                <div className="cdk-redeem-input-wrapper">
                                    <div className={`cdk-redeem-input-box ${cdkRedeemStatus === 'error' ? 'error' : ''} ${cdkChecking ? 'checking' : ''} ${cdkRedeemStatus === 'success' ? 'success' : ''}`}>
                                        <span className="cdk-redeem-key-icon">🔑</span>
                                        <input
                                            type="text"
                                            className="cdk-redeem-input"
                                            placeholder="VK-XXXX-XXXX-XXXX"
                                            value={cdkCode}
                                            onChange={(e) => {
                                                const val = e.target.value.toUpperCase().replace(/O/g, '0').replace(/I/g, '1');
                                                setCdkCode(val);
                                                setCdkRedeemMsg('');
                                                setCdkRedeemStatus('');
                                            }}
                                            onKeyDown={(e) => e.key === 'Enter' && handleRedeemCdk()}
                                            autoFocus
                                            spellCheck={false}
                                        />
                                        {cdkChecking && <span className="cdk-redeem-spinner"></span>}
                                        {!cdkChecking && cdkCode.trim() && (
                                            <button
                                                className="cdk-redeem-submit-btn"
                                                onClick={handleRedeemCdk}
                                                disabled={!cdkCode.trim()}
                                            >
                                                {t('cdkRedeem')}
                                            </button>
                                        )}
                                    </div>
                                    {cdkRedeemMsg && (
                                        <div className={`cdk-redeem-msg ${cdkRedeemStatus}`}>
                                            <span>{cdkRedeemStatus === 'success' ? '✅' : '⚠️'}</span>
                                            <span>{cdkRedeemMsg}</span>
                                        </div>
                                    )}
                                </div>


                            </div>
                        </div>
                    )}
                    {/* Dashboard Content - Live Status (pixel tab only) */}
                    {serviceTab === 'pixel' && (showLiveStatus || showTips) && (
                        <div className="live-status-section card">
                            {showLiveStatus && (
                                <>
                                    <div className="section-header">
                                        <h2>{t('liveStatusTitle')}</h2>
                                        <div className="status-legend">
                                            <span className="legend-item">
                                                <span className="legend-dot pass"></span>
                                                {liveStats.pass} Pass
                                            </span>
                                            <span className="legend-item">
                                                <span className="legend-dot failed"></span>
                                                {liveStats.failed} Failed
                                            </span>
                                        </div>
                                        {statusData.length > 0 && (
                                            <span className="status-updated-time">
                                                updated: {formatTime(statusData[statusData.length - 1]?.timestamp)}
                                            </span>
                                        )}
                                    </div>
                                    <div className="status-grid-container">
                                        <div className="status-grid three-rows">
                                            {statusData.slice(-120).map((item) => (
                                                <div
                                                    key={item.id}
                                                    className={`status-block ${item.status}`}
                                                    onMouseEnter={() => setHoveredItem(item)}
                                                    onMouseLeave={() => setHoveredItem(null)}
                                                >
                                                    {hoveredItem?.id === item.id && (
                                                        <div className="status-tooltip">
                                                            <span className="tooltip-status">
                                                                {item.status === 'pass' ? '✓ Pass' :
                                                                    item.status === 'failed' ? '✕ Failed' :
                                                                        '⏳ Processing'}
                                                            </span>
                                                            <span className="tooltip-time">{formatTime(item.timestamp)}</span>
                                                        </div>
                                                    )}
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </>
                            )}
                            {showTips && (
                                <aside className="tips-inline">
                                    <div className="tips-content">
                                        {tipsContent.split('\n').filter(line => line.trim()).map((line, i) => (
                                            <p key={i}>
                                                {line.split(/(https?:\/\/[^\s]+)/g).map((part, j) =>
                                                    /^https?:\/\//.test(part)
                                                        ? <a key={j} href={part} target="_blank" rel="noopener noreferrer">{part}</a>
                                                        : part
                                                )}
                                            </p>
                                        ))}
                                    </div>
                                    <button type="button" className="tips-dismiss" onClick={dismissTips}
                                        aria-label={t('dismissTips')} title={t('dismissTips')}>
                                        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                                            <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                                        </svg>
                                    </button>
                                </aside>
                            )}
                        </div>
                    )}

                </div>
            </div>
        </div>

            {/* Cancel Confirm Modal */}
            {cancelConfirmData && (
                <div className="cancel-confirm-overlay" onClick={() => setCancelConfirmData(null)}>
                    <div className="cancel-confirm-modal" onClick={e => e.stopPropagation()}>
                        <div className="cancel-confirm-icon">
                            <svg viewBox="0 0 24 24" width="32" height="32" fill="none" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="12" cy="12" r="10"/>
                                <line x1="12" y1="8" x2="12" y2="12"/>
                                <line x1="12" y1="16" x2="12.01" y2="16"/>
                            </svg>
                        </div>
                        <h3 className="cancel-confirm-title">{t('cancelJob')}</h3>
                        {cancelConfirmData.email && (
                            <div className="cancel-confirm-email">{maskEmail(cancelConfirmData.email)}</div>
                        )}
                        <p className="cancel-confirm-desc">{t('cancelConfirm')}</p>
                        <div className="cancel-confirm-actions">
                            <button className="cancel-confirm-btn cancel-confirm-no" onClick={() => setCancelConfirmData(null)}>
                                {lang === 'en' ? 'Keep Waiting' : '继续等待'}
                            </button>
                            <button className="cancel-confirm-btn cancel-confirm-yes" onClick={executeCancelJob}>
                                {lang === 'en' ? 'Cancel Job' : '确认取消'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
