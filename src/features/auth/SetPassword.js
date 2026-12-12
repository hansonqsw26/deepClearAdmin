/**
 * Change your own password. Shared by both portals.
 *
 *   forced: shown full screen right after signing in with a temporary password
 *           (new account or a reset by staff); nothing else opens until it is done.
 *   normal: the Password section of My account (MyAccount.js).
 */
import React, { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button, Card, PasswordField, useToast } from '../../ui/components';
import LanguageSwitch from '../../i18n/LanguageSwitch';
import { call } from '../customsTickets/customs.api';
import { getSession, saveSession } from '../../api/session';
import { Logout, loginConfirmedAction } from '../../store/actions/AuthActions';

const MIN = 8;

/** Live hints under the new password: they turn green as each rule is met. */
function Checklist({ form, forced }) {
    const { t } = useTranslation();
    const rules = [
        { ok: form.next.length >= MIN, text: t('password.ruleLength') },
        { ok: form.next.length > 0 && form.next !== form.current, text: forced ? t('password.ruleNotTemp') : t('password.ruleDifferent') },
        { ok: form.confirm.length > 0 && form.next === form.confirm, text: t('password.ruleMatch') },
    ];
    return (
        <ul className="dc-checklist" aria-live="polite">
            {rules.map((r) => (
                <li key={r.text} className={r.ok ? 'ok' : ''}>
                    <i className={r.ok ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle'} aria-hidden="true" />
                    <span>{r.text}</span>
                    <span className="visually-hidden">{r.ok ? ` (${t('password.ruleDone')})` : ''}</span>
                </li>
            ))}
        </ul>
    );
}

export function PasswordForm({ forced, onDone }) {
    const { t } = useTranslation();
    const toast = useToast();
    const [form, setForm] = useState({ current: '', next: '', confirm: '' });
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const set = (k) => (e) => {
        const value = e.target.value;
        setForm((f) => ({ ...f, [k]: value }));
        setErrors((x) => ({ ...x, [k]: undefined }));
    };

    async function submit(e) {
        e.preventDefault();
        const errs = {};
        if (!form.current) errs.current = forced ? t('password.enterTemp') : t('password.enterCurrent');
        if (form.next.length < MIN) errs.next = t('password.tooShort');
        else if (form.next === form.current) errs.next = t('password.same');
        if (!errs.next && form.next !== form.confirm) errs.confirm = t('password.mismatch');
        setErrors(errs);
        if (Object.keys(errs).length) return;
        setBusy(true);
        try {
            await call('/changePassword', { current_password: form.current, new_password: form.next });
            toast.success(t('password.saved'));
            setForm({ current: '', next: '', confirm: '' });
            onDone();
        } catch (err) {
            const f = err.fields || {};
            setErrors({
                current: f.current_password ? t('password.wrong') : undefined,
                next: f.new_password === 'too_short' ? t('password.tooShort') : f.new_password === 'same' ? t('password.same') : undefined,
            });
            if (!f.current_password && !f.new_password) toast.error(err.message);
        } finally {
            setBusy(false);
        }
    }

    return (
        <form onSubmit={submit} noValidate className="dc-acct-form">
            <p className="dc-small dc-muted" style={{ marginTop: 0 }}>{forced ? t('password.forcedLead') : t('password.lead')}</p>
            <div className="dc-grid" style={{ gridTemplateColumns: '1fr', maxWidth: 420 }}>
                <PasswordField label={forced ? t('password.currentTemp') : t('password.current')} name="current_password"
                    autoComplete="current-password" value={form.current} onChange={set('current')} error={errors.current}
                    hint={forced ? t('password.currentTempHint') : undefined} />
                <PasswordField label={t('password.next')} name="new_password" autoComplete="new-password"
                    value={form.next} onChange={set('next')} error={errors.next} />
                <PasswordField label={t('password.confirm')} name="confirm_password" autoComplete="new-password"
                    value={form.confirm} onChange={set('confirm')} error={errors.confirm} />
                <Checklist form={form} forced={forced} />
            </div>
            <div className="dc-actions" style={{ marginTop: 18 }}>
                <Button type="submit" busy={busy} icon="fa-solid fa-lock">{t('password.save')}</Button>
            </div>
        </form>
    );
}

/** Full-screen step after signing in with a temporary password. */
export function ForcedPasswordChange() {
    const { t } = useTranslation();
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const auth = useSelector((s) => s.auth && s.auth.auth);

    const done = () => {
        const session = { ...(getSession() || auth), mustChangePassword: false };
        saveSession(session);
        dispatch(loginConfirmedAction(session));
        navigate('/dashboard');
    };

    return (
        <div className="dc-forced-pw">
            <div className="dc-forced-pw-top">
                <span className="dc-forced-pw-brand"><i className="fa-solid fa-ship" /> DeepClear</span>
                <LanguageSwitch />
            </div>
            <Card title={t('password.forcedTitle')} className="dc-forced-pw-card">
                <PasswordForm forced onDone={done} />
                <button type="button" className="dc-link" style={{ marginTop: 18, display: "inline-flex", gap: 6, alignItems: "center" }} onClick={() => dispatch(Logout(navigate))}>
                    <i className="fa-solid fa-arrow-right-from-bracket" /> {t('nav.logout', { defaultValue: 'Sign out' })}
                </button>
            </Card>
        </div>
    );
}
