/**
 * My account: your own details, language, light / dark and password, on one page.
 * Shared by both portals (keep the copies identical); IS_ADMIN picks the staff or client parts.
 *
 *   /account           from the profile menu
 *   /change-password   old link: opens the same page at the Password section
 *
 * Login name, company, importer BN and staff role are managed by DeepClear's
 * account managers, so they are shown here but cannot be changed.
 */
import React, { useContext, useEffect, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, Field, Page, Segmented, Spinner, formatDate, timeAgo, useToast } from '../../ui/components';
import { LANGUAGES, setLanguage } from '../../i18n';
import { ThemeContext } from '../../context/ThemeContext';
import { call, IS_ADMIN } from '../customsTickets/customs.api';
import { getSession, saveSession } from '../../api/session';
import { Logout } from '../../store/actions/AuthActions';
import { PasswordForm } from './SetPassword';

const pick = (a) => (IS_ADMIN
    ? { full_name: a.full_name || '', email: a.email || '', phone: a.phone || '' }
    : { contact_name: a.contact_name || '', email: a.email || '', phone: a.phone || '' });

const initials = (name) => {
    const s = String(name || '?').trim();
    const words = s.split(/\s+/).filter(Boolean);
    if (words.length > 1 && /^[A-Za-z]/.test(s)) return (words[0][0] + words[1][0]).toUpperCase();
    return s.slice(0, 2).toUpperCase();
};

/** Name, login, role and a sign-out button. */
function Summary({ account }) {
    const { t } = useTranslation();
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const name = IS_ADMIN ? (account.full_name || account.login) : (account.company_name || account.login);
    return (
        <Card>
            <div className="dc-acct-head">
                <span className="dc-acct-avatar" aria-hidden="true">{initials(name)}</span>
                <div style={{ minWidth: 0 }}>
                    <div className="dc-acct-name">{name}</div>
                    <div className="dc-acct-meta">
                        <span><i className="fa-regular fa-user" style={{ marginRight: 6 }} />{t('myAccount.signInAs')} <b className="dc-mono">{account.login}</b></span>
                        {IS_ADMIN && (account.role === 'ops'
                            ? <Badge tone="gray">{t('accounts.roleOps')}</Badge>
                            : <Badge tone="teal">{t('accounts.roleFull')}</Badge>)}
                        {account.last_login_at && (
                            <span title={formatDate(account.last_login_at, true)}>{t('myAccount.lastSignIn', { when: timeAgo(account.last_login_at) })}</span>
                        )}
                    </div>
                </div>
                <div className="dc-actions">
                    <Button variant="secondary" icon="fa-solid fa-arrow-right-from-bracket" onClick={() => dispatch(Logout(navigate))}>{t('myAccount.signOut')}</Button>
                </div>
            </div>
        </Card>
    );
}

/** Contact details you can change yourself. */
function Details({ account, onSaved }) {
    const { t } = useTranslation();
    const toast = useToast();
    const [form, setForm] = useState(pick(account));
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const changed = JSON.stringify(form) !== JSON.stringify(pick(account));
    const set = (k) => (e) => {
        const value = e.target.value;
        setForm((f) => ({ ...f, [k]: value }));
        setErrors((x) => ({ ...x, [k]: undefined }));
    };

    async function save(e) {
        e.preventDefault();
        setBusy(true);
        try {
            const r = await call('/saveMyAccount', form);
            toast.success(t('myAccount.detailsSaved'));
            setErrors({});
            onSaved(r.account);
        } catch (err) {
            const f = err.fields || {};
            setErrors({
                email: f.email ? t('myAccount.badEmail') : undefined,
                full_name: f.full_name ? t('myAccount.nameRequired') : undefined,
            });
            if (!f.email && !f.full_name) toast.error(err.message);
        } finally {
            setBusy(false);
        }
    }

    return (
        <Card title={t('myAccount.detailsTitle')} sub={t(IS_ADMIN ? 'myAccount.detailsSubStaff' : 'myAccount.detailsSubClient')}>
            <dl className="dc-acct-fixed">
                {!IS_ADMIN && <><dt>{t('accounts.companyName')}</dt><dd>{account.company_name || '—'}</dd></>}
                <dt>{t('accounts.loginName')}</dt><dd className="dc-mono">{account.login}</dd>
                {!IS_ADMIN && account.address && <><dt>{t('accounts.address')}</dt><dd style={{ whiteSpace: 'pre-line' }}>{account.address}</dd></>}
                {IS_ADMIN && <><dt>{t('accounts.role')}</dt><dd>{account.role === 'ops' ? t('accounts.roleOps') : t('accounts.roleFull')}</dd></>}
            </dl>
            <p className="dc-small dc-muted" style={{ marginTop: -6 }}>
                <i className="fa-solid fa-circle-info" style={{ marginRight: 6 }} />{t(IS_ADMIN ? 'myAccount.fixedHintStaff' : 'myAccount.fixedHintClient')}
            </p>
            <form onSubmit={save} noValidate className="dc-acct-form">
                <div className="dc-grid dc-grid-3">
                    {IS_ADMIN ? (
                        <Field label={t('accounts.fullName')} required name="full_name" value={form.full_name} onChange={set('full_name')} error={errors.full_name} autoComplete="name" />
                    ) : (
                        <Field label={t('myAccount.contactName')} name="contact_name" value={form.contact_name} onChange={set('contact_name')} autoComplete="name"
                            hint={t('myAccount.contactHint')} />
                    )}
                    <Field label={t('accounts.email')} name="email" type="email" inputMode="email" value={form.email} onChange={set('email')} error={errors.email} autoComplete="email"
                        hint={IS_ADMIN ? undefined : t('myAccount.emailHint')} />
                    <Field label={t('accounts.phone')} name="phone" type="tel" inputMode="tel" value={form.phone} onChange={set('phone')} autoComplete="tel" />
                </div>
                <div className="dc-actions" style={{ marginTop: 16 }}>
                    <Button type="submit" busy={busy} disabled={!changed} icon="fa-solid fa-check">{t('common.saveChanges')}</Button>
                    {changed && <Button variant="ghost" onClick={() => { setForm(pick(account)); setErrors({}); }}>{t('myAccount.undo')}</Button>}
                </div>
            </form>
        </Card>
    );
}

/** Language and light / dark. Clients' language is also saved, so DeepClear writes to them in it. */
function Preferences({ account, onSaved }) {
    const { t, i18n } = useTranslation();
    const toast = useToast();
    const { background, changeBackground } = useContext(ThemeContext);
    const lang = LANGUAGES.includes(i18n.language) ? i18n.language : 'en';

    async function pickLang(lng) {
        setLanguage(lng);
        if (IS_ADMIN || account.preferred_lang === lng) return;
        try {
            const r = await call('/saveMyAccount', { preferred_lang: lng });
            onSaved(r.account);
            toast.success(t('myAccount.langSaved', { lng: lng === 'zh' ? '中文' : 'English' }));
        } catch (err) {
            toast.error(err.message);
        }
    }

    return (
        <Card title={t('myAccount.prefsTitle')}>
            <div className="dc-acct-row">
                <div className="dc-acct-row-label">
                    <div>{t('myAccount.language')}</div>
                    <div className="dc-small">{t(IS_ADMIN ? 'myAccount.languageHintStaff' : 'myAccount.languageHintClient')}</div>
                </div>
                <Segmented label={t('myAccount.language')} value={lang} onChange={pickLang}
                    options={[{ value: 'en', label: 'English', lang: 'en' }, { value: 'zh', label: '中文', lang: 'zh-CN' }]} />
            </div>
            <div className="dc-acct-row">
                <div className="dc-acct-row-label">
                    <div>{t('myAccount.appearance')}</div>
                    <div className="dc-small">{t('myAccount.appearanceHint')}</div>
                </div>
                <Segmented label={t('myAccount.appearance')} value={background.value === 'dark' ? 'dark' : 'light'}
                    onChange={(v) => changeBackground({ value: v, label: v === 'dark' ? 'Dark' : 'Light' })}
                    options={[
                        { value: 'light', label: t('myAccount.light'), icon: 'fa-solid fa-sun' },
                        { value: 'dark', label: t('myAccount.dark'), icon: 'fa-solid fa-moon' },
                    ]} />
            </div>
        </Card>
    );
}

/** Clients: how many importers, and whether any still needs a POA. */
function ImportersShortcut({ account }) {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const none = account.importer_count === 0;
    return (
        <Card title={t('importers.title')}>
            <div className="dc-acct-row">
                <div className="dc-acct-row-label">
                    <div>
                        {none ? t('myAccount.noImporters') : t('accounts.importerCount', { count: account.importer_count })}
                        {' '}
                        {!none && (account.poa_issues > 0
                            ? <Badge tone="amber">{t('myAccount.poaNeeded', { count: account.poa_issues })}</Badge>
                            : <Badge tone="green">{t('accounts.poaOk')}</Badge>)}
                    </div>
                    <div className="dc-small">{t('myAccount.importersHint')}</div>
                </div>
                <Button variant={account.poa_issues > 0 ? 'primary' : 'secondary'} icon="fa-solid fa-file-signature" onClick={() => navigate('/importers')}>
                    {account.poa_issues > 0 ? t('myAccount.uploadPoa') : t('myAccount.openImporters')}
                </Button>
            </div>
        </Card>
    );
}

export default function MyAccount({ focus }) {
    const { t } = useTranslation();
    const [account, setAccount] = useState(null);
    const [error, setError] = useState('');
    const passwordRef = useRef(null);

    useEffect(() => {
        call('/getMyAccount').then((r) => setAccount(r.account)).catch((e) => setError(e.message));
    }, []);

    useEffect(() => {
        if (focus !== 'password' || !account || !passwordRef.current) return;
        passwordRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
        const input = passwordRef.current.querySelector('input');
        if (input) input.focus({ preventScroll: true });
    }, [focus, account]);

    const saved = (a) => {
        setAccount(a);
        // Staff: the sidebar greets you by your name.
        if (IS_ADMIN && a.full_name) {
            const session = getSession();
            if (session) saveSession({ ...session, name: a.full_name });
        }
    };

    return (
        <Page title={t('myAccount.title')} subtitle={t('myAccount.subtitle')}>
            {error && <div className="dc-alert dc-tone-red" style={{ marginBottom: 16 }}>{error}</div>}
            {!account && !error && <Spinner />}
            {account && (
                <>
                    <Summary account={account} />
                    <Details key={JSON.stringify(pick(account))} account={account} onSaved={saved} />
                    <Preferences account={account} onSaved={saved} />
                    {!IS_ADMIN && <ImportersShortcut account={account} />}
                    <div ref={passwordRef} id="password" style={{ scrollMarginTop: 90 }}>
                        <Card title={t('password.title')}>
                            <PasswordForm onDone={() => {}} />
                        </Card>
                    </div>
                </>
            )}
        </Page>
    );
}
