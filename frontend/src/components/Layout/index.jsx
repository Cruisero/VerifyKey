import { useState, useRef, useEffect, useCallback } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useTheme } from '../../stores/ThemeContext';
import { useLang } from '../../stores/LanguageContext';
import { useAuth } from '../../stores/AuthContext';
import logoImg from '../../assets/logo.png';
import logoDarkImg from '../../assets/logo-dark.png';
import { copyToClipboard } from '../../utils/clipboard';
import './Layout.css';

const API_BASE = import.meta.env.VITE_API_URL || '';

export default function Layout({ children }) {
    const { theme, toggleTheme } = useTheme();
    const { lang, toggleLang, t } = useLang();
    const { user, logout, getToken, refreshUser } = useAuth();
    const hasAdminAccess = user?.role === 'admin' || (user?.admin_permissions || []).length > 0;
    const navigate = useNavigate();
    const location = useLocation();
    const [announcement, setAnnouncement] = useState(null);
    const [annDismissed, setAnnDismissed] = useState(false);
    const [showDropdown, setShowDropdown] = useState(false);
    const [showInviteModal, setShowInviteModal] = useState(false);
    const [showCreditsPopover, setShowCreditsPopover] = useState(false);
    const [inviteStats, setInviteStats] = useState(null);
    const [copied, setCopied] = useState(false);
    const [headerCdkCode, setHeaderCdkCode] = useState('');
    const [headerCdkStatus, setHeaderCdkStatus] = useState('');
    const [headerCdkMsg, setHeaderCdkMsg] = useState('');
    
    // WeChat customer service
    const [config, setConfig] = useState(null);
    const [showCsPopover, setShowCsPopover] = useState(false);
    const [wechatCopied, setWechatCopied] = useState(false);
    const csRef = useRef(null);

    // Service status (used to hide SheerID-specific UI when delisted)
    const [serviceStatus, setServiceStatus] = useState(() => {
        try {
            const cached = localStorage.getItem('onepass_service_status');
            return cached ? JSON.parse(cached) : null;
        } catch {
            return null;
        }
    });

    const isSheerIdHidden = !!(
        serviceStatus?.upixel?.sheeridHidden ||
        serviceStatus?.hidden?.gemini_sheerid ||
        serviceStatus?.manual?.gemini_sheerid === 'hidden' ||
        serviceStatus?.manual?.gemini_sheerid === 'delisted'
    );

    const dropdownRef = useRef(null);
    const inviteRef = useRef(null);
    const creditsRef = useRef(null);

    useEffect(() => {
        fetch(`${API_BASE}/api/announcement`)
            .then(r => r.ok ? r.json() : null)
            .then(data => { if (data?.enabled && data.content) setAnnouncement(data); })
            .catch(() => {});

        fetch(`${API_BASE}/api/config`)
            .then(r => r.ok ? r.json() : null)
            .then(data => { if (data) setConfig(data); })
            .catch(() => {});
    }, []);

    useEffect(() => {
        const fetchServiceStatus = async () => {
            try {
                const res = await fetch(`${API_BASE}/api/service-status`);
                if (res.ok) {
                    const data = await res.json();
                    setServiceStatus(data);
                    try {
                        localStorage.setItem('onepass_service_status', JSON.stringify(data));
                    } catch {}
                }
            } catch {}
        };
        fetchServiceStatus();
        const interval = setInterval(fetchServiceStatus, 15000);
        window.addEventListener('onepass-service-status-changed', fetchServiceStatus);
        return () => {
            clearInterval(interval);
            window.removeEventListener('onepass-service-status-changed', fetchServiceStatus);
        };
    }, []);

    useEffect(() => {
        const handleClickOutside = (event) => {
            if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
                setShowDropdown(false);
            }
            if (inviteRef.current && !inviteRef.current.contains(event.target)) {
                setShowInviteModal(false);
            }
            if (creditsRef.current && !creditsRef.current.contains(event.target)) {
                setShowCreditsPopover(false);
            }
            if (csRef.current && !csRef.current.contains(event.target)) {
                setShowCsPopover(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    useEffect(() => {
        if (showInviteModal && user) {
            const token = getToken();
            if (token) {
                fetch(`${API_BASE}/api/auth/invite-stats`, {
                    headers: { 'Authorization': `Bearer ${token}` }
                })
                    .then(r => r.json())
                    .then(data => setInviteStats(data))
                    .catch(() => {});
            }
        }
    }, [showInviteModal, user]);

    const handleLogout = () => {
        setShowDropdown(false);
        logout();
        navigate('/');
    };

    const inviteLink = user?.invite_code
        ? `${window.location.origin}/?ref=${user.invite_code}`
        : '';
    const currentInviteRef = new URLSearchParams(location.search).get('ref') || sessionStorage.getItem('invite_ref');
    const loginPath = currentInviteRef
        ? `/login?ref=${encodeURIComponent(currentInviteRef)}`
        : '/login';

    const handleCopyInvite = async () => {
        if (!inviteLink) return;
        const ok = await copyToClipboard(inviteLink);
        if (ok) {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        }
    };

    const handleCopyWechat = async () => {
        const wechatId = config?.customerService?.wechatId;
        if (!wechatId) return;
        const ok = await copyToClipboard(wechatId);
        if (ok) {
            setWechatCopied(true);
            setTimeout(() => setWechatCopied(false), 2000);
        }
    };

    const handleHeaderCdkRedeem = useCallback(async () => {
        const code = headerCdkCode.trim();
        if (!code) return;
        if (!user) {
            setHeaderCdkStatus('error');
            setHeaderCdkMsg(t('cdkLoginFirst'));
            return;
        }
        setHeaderCdkStatus('checking');
        setHeaderCdkMsg('');
        try {
            const token = getToken();
            const res = await fetch(`${API_BASE}/api/cdk/redeem`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
                body: JSON.stringify({ code })
            });
            const data = await res.json();
            if (res.ok && data.success) {
                setHeaderCdkStatus('success');
                setHeaderCdkMsg(t('redeemCreditsSuccess').replace('{credits}', data.credits_added));
                setHeaderCdkCode('');
                refreshUser?.();
                setTimeout(() => { setHeaderCdkStatus(''); setHeaderCdkMsg(''); }, 3000);
            } else {
                setHeaderCdkStatus('error');
                setHeaderCdkMsg(data.detail || data.message || t('cdkRedeemFailed'));
            }
        } catch {
            setHeaderCdkStatus('error');
            setHeaderCdkMsg(t('networkError'));
        }
    }, [headerCdkCode, user, getToken, refreshUser, t]);

    return (
        <div className="layout">
            <header className="header glass">
                <div className="header-content">
                    <Link to="/" className="logo">
                        <img src={theme === 'dark' ? logoDarkImg : logoImg} alt="OnePASS" className="logo-img" />
                    </Link>

                    <div className="header-actions">
                        {/* Credits Pill - Always visible */}
                        <div className="credits-container" ref={creditsRef}>
                            <button
                                className="header-credits-pill"
                                onClick={() => setShowCreditsPopover(!showCreditsPopover)}
                            >
                                <span className="credits-pill-icon">💎</span>
                                <span className="credits-pill-amount">
                                    {user ? (typeof user.credits === 'number' ? user.credits.toFixed(1) : user.credits) : '0.0'}
                                </span>
                                <span className="credits-pill-label">{t('credits')}</span>
                            </button>

                            {showCreditsPopover && (
                                <div className="credits-popover">
                                    <div className="credits-popover-balance">
                                        <span className="credits-popover-balance-icon">💎</span>
                                        <span className="credits-popover-balance-amount">
                                            {user ? (typeof user.credits === 'number' ? user.credits.toFixed(1) : user.credits) : '0.0'}
                                        </span>
                                        <span className="credits-popover-balance-label">{t('creditsBalance')}</span>
                                    </div>
                                    <div className="credits-popover-divider"></div>
                                    <div className="credits-popover-section">
                                        <div className="credits-popover-section-title">{t('redeemCreditsTitle')}</div>
                                        <div className="credits-popover-cdk-row">
                                            <input
                                                type="text"
                                                className="credits-popover-cdk-input"
                                                placeholder="VK-XXXX-XXXX-XXXX"
                                                value={headerCdkCode}
                                                onChange={(e) => setHeaderCdkCode(e.target.value.toUpperCase().replace(/O/g, '0').replace(/I/g, '1'))}
                                                onKeyDown={(e) => e.key === 'Enter' && handleHeaderCdkRedeem()}
                                            />
                                            <button
                                                className="credits-popover-cdk-btn"
                                                onClick={handleHeaderCdkRedeem}
                                                disabled={headerCdkStatus === 'checking'}
                                            >
                                                {headerCdkStatus === 'checking' ? '...' : t('redeemBtn')}
                                            </button>
                                        </div>
                                        {headerCdkMsg && (
                                            <div className={`credits-popover-cdk-msg ${headerCdkStatus}`}>
                                                {headerCdkMsg}
                                            </div>
                                        )}
                                    </div>
                                    <div className="credits-popover-divider"></div>
                                    <a
                                        href="https://haodongxi.shop"
                                        className="credits-popover-buy-btn"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                    >
                                        {t('purchaseCreditsTitle')}
                                    </a>
                                </div>
                            )}
                        </div>

                        {/* Invite Button - Always visible */}
                        <div className="invite-container" ref={inviteRef}>
                            <button
                                className="header-invite-btn"
                                onClick={() => setShowInviteModal(!showInviteModal)}
                                title={t('inviteFriends')}
                            >
                                <span>🎁</span>
                                <span>{t('inviteBtn')}</span>
                            </button>

                            {showInviteModal && (
                                <div className="invite-popover">
                                    <div className="invite-popover-title">{t('inviteFriendsEarn')}</div>
                                    <p className="invite-popover-desc" dangerouslySetInnerHTML={{ __html: t('inviteDesc') }} />
                                    {user ? (
                                        <>
                                            <div className="invite-link-box">
                                                <input
                                                    type="text"
                                                    value={inviteLink}
                                                    readOnly
                                                    className="invite-link-input"
                                                />
                                                <button
                                                    className="invite-copy-btn"
                                                    onClick={handleCopyInvite}
                                                >
                                                    {copied ? t('copied') : t('copy')}
                                                </button>
                                            </div>
                                            <div className="invite-stats-row">
                                                <div className="invite-stat">
                                                    <span className="invite-stat-val">{inviteStats?.invitedCount ?? 0}</span>
                                                    <span className="invite-stat-label">{t('invitedCountLabel')}</span>
                                                </div>
                                                <div className="invite-stat">
                                                    <span className="invite-stat-val">+{inviteStats?.totalRewards?.toFixed(1) ?? '0.0'}</span>
                                                    <span className="invite-stat-label">{t('earnedCreditsLabel')}</span>
                                                </div>
                                            </div>
                                            {inviteStats?.details && inviteStats.details.length > 0 && (
                                                <div className="invite-details-section">
                                                    <div className="invite-details-title">{t('recentInvites')}</div>
                                                    <div className="invite-details-list">
                                                        {inviteStats.details.map((d, i) => (
                                                            <div className="invite-detail-item" key={i}>
                                                                 <div className="invite-detail-left">
                                                                     <span className="invite-detail-email">{d.email}</span>
                                                                     <span className="invite-detail-time">
                                                                         {d.registeredAt ? new Date(d.registeredAt).toLocaleDateString(lang === 'zh' ? 'zh-CN' : 'en-US', { month: 'short', day: 'numeric' }) : ''}
                                                                     </span>
                                                                 </div>
                                                                 <span className={`invite-detail-badge ${d.rewarded ? 'rewarded' : 'pending'}`}>
                                                                     {d.rewarded ? t('rewardedStatus') : t('pendingStatus')}
                                                                 </span>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                            {inviteStats && inviteStats.details && inviteStats.details.length === 0 && (
                                                <div className="invite-empty-hint">{t('noInvitesYet')}</div>
                                            )}
                                        </>
                                    ) : (
                                        <div className="invite-login-hint">
                                            {lang === 'zh' ? (
                                                <>
                                                    <Link to={loginPath} onClick={() => setShowInviteModal(false)}>登录</Link> 后即可获取邀请链接
                                                </>
                                            ) : (
                                                <>
                                                    Please <Link to={loginPath} onClick={() => setShowInviteModal(false)}>Log in</Link> to get your referral link
                                                </>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>

                        <button
                            className="lang-toggle"
                            onClick={toggleLang}
                            title={lang === 'zh' ? 'Switch to English' : '切换到中文'}
                        >
                            {lang === 'zh' ? 'EN' : '中'}
                        </button>
                        <button
                            className="theme-toggle"
                            onClick={toggleTheme}
                            title={theme === 'dark' ? t('switchThemeLight') : t('switchThemeDark')}
                        >
                            {theme === 'dark' ? '☀️' : '🌙'}
                        </button>

                        {user ? (
                            <div className="user-menu-container" ref={dropdownRef}>
                                <button
                                    className="user-trigger"
                                    onClick={() => setShowDropdown(!showDropdown)}
                                >
                                    <span className="user-avatar-small">
                                        {user.username?.charAt(0).toUpperCase()}
                                    </span>
                                </button>

                                {showDropdown && (
                                    <div className="user-dropdown">
                                        <div className="dropdown-header">
                                            <span className="dropdown-name">{user.username}</span>
                                            <span className="dropdown-email">{user.email}</span>
                                        </div>
                                        <div className="dropdown-divider"></div>
                                        {hasAdminAccess && (
                                            <Link
                                                to="/admin"
                                                className="dropdown-item"
                                                onClick={() => setShowDropdown(false)}
                                            >
                                                <span>⚙️</span>
                                                <span>{t('adminPanel')}</span>
                                            </Link>
                                        )}
                                        <div className="dropdown-divider"></div>
                                        <button
                                            className="dropdown-item logout"
                                            onClick={handleLogout}
                                        >
                                            <span>🚪</span>
                                            <span>{t('logout')}</span>
                                        </button>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <Link to={loginPath} className="header-login-btn">
                                <span>👤</span>
                                <span>{t('loginTab')}</span>
                            </Link>
                        )}
                    </div>
                </div>
            </header>

            {announcement && !annDismissed && (
                <div style={{
                    background: announcement.type === 'warning' ? 'linear-gradient(90deg,#fffbeb,#fef9c3)' :
                                announcement.type === 'success' ? 'linear-gradient(90deg,#f0fdf4,#dcfce7)' :
                                'linear-gradient(90deg,#eff6ff,#dbeafe)',
                    borderBottom: `1px solid ${announcement.type === 'warning' ? '#fde68a' : announcement.type === 'success' ? '#bbf7d0' : '#bfdbfe'}`,
                    padding: '8px 20px',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px',
                    fontSize: '13px', color: '#1e293b', position: 'relative'
                }}>
                    <span>{announcement.type === 'warning' ? '⚠️' : announcement.type === 'success' ? '✅' : '📢'}</span>
                    <span>{announcement.content}</span>
                    <button onClick={() => setAnnDismissed(true)} style={{
                        position: 'absolute', right: '14px', background: 'none', border: 'none',
                        cursor: 'pointer', fontSize: '15px', color: '#94a3b8', lineHeight: 1, padding: '2px 4px'
                    }}>✕</button>
                </div>
            )}
            <main className="main-content">
                {children}
            </main>

            <footer className="footer">
                <div className="footer-content">
                    <p>{t('footerRights')}</p>
                    <div className="footer-links">
                        <Link to="/api-docs">{t('apiDocsLink')}</Link>
                        <a href="#">{t('terms')}</a>
                        <a href="#">{t('privacy')}</a>
                        <a href="#">{t('contact')}</a>
                    </div>
                </div>
            </footer>
            {/* WeChat Customer Support Float Button */}
            {config?.customerService?.wechatId && (
                <div className="customer-support-float-container" ref={csRef}>
                    <button
                        className="customer-support-float-btn"
                        onClick={() => setShowCsPopover(!showCsPopover)}
                        title={t('contactCustomerService')}
                    >
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="cs-float-svg">
                            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
                        </svg>
                        <span className="cs-float-text">{t('customerServiceTitle')}</span>
                    </button>

                    {showCsPopover && (
                        <div className="cs-popover-card glass">
                            <div className="cs-popover-header">
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="#7c5cfc" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
                                    </svg>
                                    <h4>{t('contactCustomerService')}</h4>
                                </div>
                                <button className="cs-popover-close" onClick={() => setShowCsPopover(false)}>✕</button>
                            </div>
                            <div className="cs-popover-body">
                                {config.customerService.qrCodeUrl && (
                                    <div className="cs-qr-container">
                                        <img src={config.customerService.qrCodeUrl} alt="Customer Support QR Code" className="cs-qr-code" />
                                        <p className="cs-qr-hint">{t('scanQrContact')}</p>
                                    </div>
                                )}
                                <div className="cs-wechat-row">
                                    <span className="cs-wechat-label">{config.customerService.channelName || t('csAccountLabel')}:</span>
                                    <span className="cs-wechat-value">{config.customerService.wechatId}</span>
                                    <button className="cs-copy-btn" onClick={handleCopyWechat}>
                                        {wechatCopied ? '✓' : t('copy')}
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Extract Link Float Button (Left) - hidden when Gemini SheerID service is delisted */}
            {!isSheerIdHidden && (
                <div className="extract-link-float-container">
                    <a
                        href="https://onepass.fun/bookmarklet.html"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="extract-link-float-btn"
                        title={t('extractLink') || '提取链接'}
                    >
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="extract-link-float-svg">
                            <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"></path>
                            <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"></path>
                        </svg>
                        <span className="extract-link-float-text">{t('extractLink') || '提取链接'}</span>
                    </a>
                </div>
            )}
        </div>
    );
}
