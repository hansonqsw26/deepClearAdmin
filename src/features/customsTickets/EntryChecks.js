/**
 * Staff only: value and description checks before the customs entry is filed.
 *
 * EntryChecksCard    flags for values, descriptions, weights and quantities that do not
 *                    match or add up across the commercial invoice, packing list and B/L
 *                    (and the confirmed HS lines). "Calculated" flags come from plain rules
 *                    and are always there; "AI" flags come from Claude reading the three
 *                    documents side by side. The broker dismisses each flag (with a reason)
 *                    or fixes the file; flags never block anything.
 * EntryChecksStatus  one line in the customs entry panel: how many flags are still open.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { docName, isZh } from '../../i18n';
import { Badge, Button, Card, Field, Spinner, display, timeAgo, useToast } from '../../ui/components';
import { call } from './customs.api';

export const entryCheckApi = {
    get: (mainId) => call('/getCbEntryChecks', { main_id: mainId }),
    run: (mainId, force = false) => call('/runCbEntryChecks', { main_id: mainId, force }),
    dismiss: (mainId, key, reason) => call('/dismissCbEntryFlag', { main_id: mainId, key, reason }),
    reopen: (mainId, key) => call('/dismissCbEntryFlag', { main_id: mainId, key, undo: true }),
};

const DOCS = ['commercial invoice', 'packing list', 'bill of lading'];
const SEVERITY_TONE = { problem: 'red', check: 'amber' };
const CATEGORY_ICON = { value: 'fa-solid fa-dollar-sign', description: 'fa-solid fa-align-left', weight: 'fa-solid fa-weight-hanging', quantity: 'fa-solid fa-boxes-stacked' };

const text = (f) => (isZh() ? f.zh || f.en : f.en);
const fix = (f) => (isZh() ? f.fix_zh || f.fix_en : f.fix_en);

function Flag({ flag, onDismiss, onReopen, busy }) {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const [reason, setReason] = useState('');
    const dismissed = Boolean(flag.dismissed);
    return (
        <li className="dc-entry-flag" data-testid="entry-flag" data-key={flag.key}
            style={{ border: '1px solid var(--dc-line)', borderRadius: 10, padding: 12, marginBottom: 10, listStyle: 'none', opacity: dismissed ? 0.75 : 1 }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 6 }}>
                <Badge tone={dismissed ? 'gray' : SEVERITY_TONE[flag.severity]}>{t(`entryCheck.severity.${flag.severity}`)}</Badge>
                <Badge tone="gray" plain><i className={CATEGORY_ICON[flag.category]} style={{ marginRight: 4 }} />{t(`entryCheck.category.${flag.category}`)}</Badge>
                <Badge tone={flag.source === 'ai' ? 'violet' : 'blue'} plain title={t(`entryCheck.sourceHint.${flag.source}`)}>{t(`entryCheck.source.${flag.source}`)}</Badge>
                {flag.line_no ? <span className="dc-small dc-muted">{t('entryCheck.line', { n: flag.line_no })}</span> : null}
                {!dismissed && !open && (
                    <Button size="sm" variant="ghost" icon="fa-solid fa-check" style={{ marginLeft: 'auto' }} onClick={() => setOpen(true)} data-testid="entry-flag-dismiss">{t('entryCheck.dismiss')}</Button>
                )}
            </div>
            <div style={{ overflowWrap: 'anywhere' }}>{text(flag)}</div>
            {flag.values && flag.values.length > 0 && (
                <div className="dc-small dc-muted" style={{ marginTop: 4, overflowWrap: 'anywhere' }}>
                    {flag.values.map((v) => `${docName(v.document)}: ${v.value}`).join(' · ')}
                </div>
            )}
            {fix(flag) && !dismissed && (
                <div className="dc-small" style={{ marginTop: 6 }}><i className="fa-solid fa-arrow-right" style={{ marginRight: 6, color: 'var(--dc-teal, #0f766e)' }} />{fix(flag)}</div>
            )}
            {dismissed && (
                <div className="dc-small dc-muted" style={{ marginTop: 6 }}>
                    {t('entryCheck.dismissedBy', { who: display(flag.dismissed.dismissed_by), when: timeAgo(flag.dismissed.dismissed_at) })}
                    {flag.dismissed.reason ? ` · ${flag.dismissed.reason}` : ''}
                    {' '}<button type="button" className="dc-link" disabled={busy} onClick={() => onReopen(flag)}>{t('entryCheck.reopen')}</button>
                </div>
            )}
            {!dismissed && open && (
                <div style={{ marginTop: 8 }}>
                    <Field label={t('entryCheck.reason')} name={`reason-${flag.key}`} value={reason} hint={t('entryCheck.reasonHint')} autoFocus
                        onChange={(e) => setReason(e.target.value)} />
                    <div className="dc-actions end" style={{ marginTop: 6 }}>
                        <Button size="sm" variant="ghost" onClick={() => { setOpen(false); setReason(''); }}>{t('common.cancel')}</Button>
                        <Button size="sm" busy={busy} icon="fa-solid fa-check" onClick={() => onDismiss(flag, reason)} data-testid="entry-flag-confirm">{t('entryCheck.dismissConfirm')}</Button>
                    </div>
                </div>
            )}
        </li>
    );
}

export function EntryChecksCard({ ticket, refreshKey, onSummary }) {
    const { t } = useTranslation();
    const toast = useToast();
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [running, setRunning] = useState(false);
    const [busyKey, setBusyKey] = useState(null);
    const [showDismissed, setShowDismissed] = useState(false);

    const take = useCallback((d) => {
        setData(d);
        setError('');
        if (onSummary) onSummary({ open: d.open, problems: d.open_problems, checked: Boolean(d.last_check) });
    }, [onSummary]);
    const load = useCallback(() => {
        entryCheckApi.get(ticket.main_id).then(take).catch((e) => setError(e.message));
    }, [ticket.main_id, take]);
    useEffect(() => { load(); }, [load, refreshKey]);

    const run = async () => {
        setRunning(true);
        try {
            const d = await entryCheckApi.run(ticket.main_id, Boolean(data && data.last_check && !data.last_check.stale));
            take(d);
            toast.success(d.open ? t('entryCheck.doneFlags', { count: d.open }) : t('entryCheck.doneClean'));
        } catch (e) {
            toast.error(e.message);
        } finally {
            setRunning(false);
        }
    };
    const dismiss = async (flag, reason) => {
        setBusyKey(flag.key);
        try {
            take(await entryCheckApi.dismiss(ticket.main_id, flag.key, reason));
            toast.success(t('entryCheck.dismissed'));
        } catch (e) {
            toast.error(e.message);
        } finally {
            setBusyKey(null);
        }
    };
    const reopen = async (flag) => {
        setBusyKey(flag.key);
        try {
            take(await entryCheckApi.reopen(ticket.main_id, flag.key));
        } catch (e) {
            toast.error(e.message);
        } finally {
            setBusyKey(null);
        }
    };

    const title = t('entryCheck.title');
    if (error) return <Card id="dc-entry-checks" title={title}><div className="dc-alert dc-tone-red">{error}</div></Card>;
    if (!data) return <Card id="dc-entry-checks" title={title} sub={t('entryCheck.sub')}><Spinner /></Card>;

    const open = data.flags.filter((f) => !f.dismissed);
    const closed = data.flags.filter((f) => f.dismissed);
    const last = data.last_check;
    const canRun = data.ai_enabled && data.documents.length > 0;

    return (
        <Card id="dc-entry-checks" title={title} sub={t('entryCheck.sub')}>
            <div data-testid="entry-checks-card">
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
                    {DOCS.map((d) => {
                        const f = data.documents.find((x) => x.file_type === d);
                        return (
                            <Badge key={d} tone={f ? 'green' : 'gray'} plain title={f ? f.file_name : t('entryCheck.notUploaded')}>
                                <i className={f ? 'fa-solid fa-circle-check' : 'fa-regular fa-circle'} style={{ marginRight: 4 }} />{docName(d)}
                            </Badge>
                        );
                    })}
                </div>

                {last && last.stale && (
                    <div className="dc-alert dc-tone-amber" style={{ marginBottom: 10 }} data-testid="entry-checks-stale">
                        <i className="fa-solid fa-rotate" style={{ marginRight: 8 }} />{t('entryCheck.stale')}
                    </div>
                )}

                {(last || data.flags.length > 0) && (
                    <div className={`dc-alert ${open.length === 0 ? 'dc-tone-green' : data.open_problems ? 'dc-tone-red' : 'dc-tone-amber'}`} style={{ marginBottom: 12 }} data-testid="entry-checks-summary">
                        <i className={open.length === 0 ? 'fa-solid fa-circle-check' : 'fa-solid fa-triangle-exclamation'} style={{ marginRight: 8 }} />
                        {open.length === 0
                            ? (last ? t('entryCheck.allClear') : t('entryCheck.rulesClear'))
                            : t(`entryCheck.${!data.open_problems ? 'summaryCheck' : open.length === data.open_problems ? 'summaryFix' : 'summary'}`,
                                { problems: data.open_problems, checks: open.length - data.open_problems })}
                    </div>
                )}

                {open.length > 0 && <ul style={{ padding: 0, margin: 0 }}>{open.map((f) => <Flag key={f.key} flag={f} busy={busyKey === f.key} onDismiss={dismiss} onReopen={reopen} />)}</ul>}

                {closed.length > 0 && (
                    <div style={{ marginTop: 6 }}>
                        <button type="button" className="dc-link dc-small" onClick={() => setShowDismissed((s) => !s)}>
                            {showDismissed ? t('entryCheck.hideDismissed') : t('entryCheck.showDismissed', { count: closed.length })}
                        </button>
                        {showDismissed && <ul style={{ padding: 0, margin: '8px 0 0' }}>{closed.map((f) => <Flag key={f.key} flag={f} busy={busyKey === f.key} onDismiss={dismiss} onReopen={reopen} />)}</ul>}
                    </div>
                )}

                <div style={{ marginTop: 12 }}>
                    {!data.ai_enabled && <p className="dc-small dc-muted" style={{ margin: '0 0 8px' }}>{t('entryCheck.off')}</p>}
                    {data.documents.length === 0 && <p className="dc-small dc-muted" style={{ margin: '0 0 8px' }}>{t('entryCheck.noDocs')}</p>}
                    {data.missing.length > 0 && data.documents.length > 0 && (
                        <p className="dc-small dc-muted" style={{ margin: '0 0 8px' }}>{t('entryCheck.missing', { docs: data.missing.map((d) => docName(d)).join(isZh() ? '、' : ', ') })}</p>
                    )}
                    {canRun && (
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                            <Button icon="fa-solid fa-wand-magic-sparkles" busy={running} variant={last && !last.stale ? 'secondary' : 'primary'} onClick={run} data-testid="entry-checks-run">
                                {last ? t('entryCheck.runAgain') : t('entryCheck.run')}
                            </Button>
                            {last && <span className="dc-small dc-muted">{t('entryCheck.checkedBy', { who: display(last.created_by), when: timeAgo(last.created_at) })}</span>}
                        </div>
                    )}
                    {running && <div className="dc-small dc-muted" style={{ marginTop: 6 }}>{t('entryCheck.running')}</div>}
                </div>
            </div>
        </Card>
    );
}

/** In the customs entry panel: open flags, with a link to the card. */
export function EntryChecksStatus({ summary, onOpen }) {
    const { t } = useTranslation();
    if (!summary) return null;
    const clear = summary.open === 0;
    let label;
    if (!clear) label = t('entryCheck.statusOpen', { count: summary.open });
    else label = summary.checked ? t('entryCheck.statusClear') : t('entryCheck.statusNotRun');
    const tone = clear ? (summary.checked ? '' : 'dc-alert dc-tone-amber') : `dc-alert ${summary.problems ? 'dc-tone-red' : 'dc-tone-amber'}`;
    return (
        <div className={`dc-small ${tone}`} style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }} data-testid="entry-checks-status">
            <i className={clear && summary.checked ? 'fa-solid fa-circle-check' : 'fa-solid fa-triangle-exclamation'} style={{ color: clear && summary.checked ? 'var(--dc-green)' : undefined }} />
            <span>{label}</span>
            <button type="button" className="dc-link" onClick={onOpen}>{t('entryCheck.statusLink')}</button>
        </div>
    );
}
