/**
 * Home page with live numbers from POST /<role>/dashboard.
 * Admin: workload across all clients. Client: their own shipments.
 */
import { TRUCKING_ENABLED } from '../../config/env';
import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, EmptyState, Page, Spinner, StatTile, formatDate, timeAgo } from '../../ui/components';
import { cbsaName, eventText, stageName } from '../../i18n';
import { customsApi, IS_ADMIN } from '../customsTickets/customs.api';
import { StageBadge } from '../customsTickets/CustomsBits';
import { STAGE_TONE } from '../customsTickets/customsMeta';
import { getSession } from '../../api/session';

const PIPELINE = ['submitted', 'in_review', 'awaiting_client', 'release_requested', 'cbsa_exam', 'released', 'accounted'];

const PIPELINE_FILTER = {
    submitted: 'review', in_review: 'review', awaiting_client: IS_ADMIN ? 'waiting' : 'attention', release_requested: 'cbsa',
    cbsa_exam: 'attention', released: 'released', accounted: 'released',
};

/**
 * Staff: what DeepClear has to act on, and what waits on the client (action needed, CAD to confirm).
 * Older APIs sent both in one list; then the waiting ones are picked out here.
 */
function splitForStaff(data) {
    if (Array.isArray(data.waiting_on_client)) {
        return { attention: data.attention, waiting: data.waiting_on_client, attentionCount: data.customs.needs_attention };
    }
    const waits = (r) => r.stage === 'awaiting_client' && !r.client_replied && r.attention_status == null;
    const attention = data.attention.filter((r) => !waits(r));
    return { attention, waiting: data.attention.filter(waits), attentionCount: Math.max(0, data.customs.needs_attention - (data.attention.length - attention.length)) };
}

/** The badge on a row of the dashboard lists. */
function RowBadge({ row, t }) {
    if (row.client_replied) return <Badge tone="violet"><i className="fa-regular fa-comment-dots" /> {t('details.clientReplied')}</Badge>;
    if (row.cad_to_confirm && !IS_ADMIN) return <Badge tone="amber"><i className="fa-solid fa-file-signature" /> {t('dash.confirmCadBadge')}</Badge>;
    if (row.cad_to_confirm && IS_ADMIN && row.stage !== 'cbsa_exam' && row.attention_status == null) {
        return <Badge tone="gray"><i className="fa-regular fa-hourglass-half" /> {t('dash.cadSentBadge')}</Badge>;
    }
    if (row.attention_status != null) return <Badge tone={STAGE_TONE.cbsa_exam}>{cbsaName(row.attention_status, row.attention_label)}</Badge>;
    if (row.stage === 'awaiting_client' && IS_ADMIN) return <Badge tone="gray"><i className="fa-regular fa-hourglass-half" /> {t('dash.waitingBadge')}</Badge>;
    return <Badge tone={STAGE_TONE[row.stage === 'awaiting_client' ? 'awaiting_client' : 'cbsa_exam']}>{stageName(row.stage, row.attention_label)}</Badge>;
}

function FileRows({ rows, go, t }) {
    return (
        <ul className="dc-list-plain">
            {rows.map((row) => (
                <li key={row.main_id} className="clickable" onClick={go(`/customs-ticket-details?main_id=${row.main_id}`)}>
                    <div style={{ minWidth: 0 }}>
                        <div className="dc-strong">{row.reference_number}</div>
                        {IS_ADMIN && <div className="dc-small dc-muted">{row.company_name || row.client_name}</div>}
                    </div>
                    <RowBadge row={row} t={t} />
                </li>
            ))}
        </ul>
    );
}

export default function Dashboard() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const session = getSession() || {};

    useEffect(() => {
        customsApi.dashboard().then(setData).catch((e) => setError(e.message));
    }, []);

    const go = (path) => () => navigate(path);
    const hello = (session.name || session.email) ? t('dash.hello', { email: session.name || session.email }) : t('dash.helloPlain');
    const newLabel = IS_ADMIN ? t('common.newFile') : t('common.newShipment');
    const staff = data && IS_ADMIN ? splitForStaff(data) : null;
    const attentionRows = data ? (staff ? staff.attention : data.attention) : [];
    const attentionCount = data ? (staff ? staff.attentionCount : data.customs.needs_attention) : 0;
    // Client: CADs to confirm get their own banner at the top.
    const cadRows = data && !IS_ADMIN ? data.attention.filter((r) => r.cad_to_confirm) : [];
    const cadCount = data && !IS_ADMIN ? Math.max(cadRows.length, Number(data.customs.cad_to_confirm) || 0) : 0;

    return (
        <Page
            title={hello}
            subtitle={IS_ADMIN ? t('dash.subAdmin') : t('dash.subClient')}
            actions={(
                <>
                    <Button variant="secondary" icon="fa-solid fa-chart-column" onClick={go('/ticket-summary')}>{t('dash.summary')}</Button>
                    <Button icon="fa-solid fa-plus" onClick={go('/create-customs-ticket')}>{newLabel}</Button>
                </>
            )}
        >
            {error && <div className="dc-alert dc-tone-red">{error}</div>}
            {!data && !error && <Spinner />}
            {data && (
                <>
                    {cadCount > 0 && (
                        <div className="dc-alert dc-tone-amber dc-cad-banner" data-testid="cad-banner">
                            <i className="fa-solid fa-file-signature dc-cad-banner-icon" />
                            <div style={{ flex: '1 1 240px' }}>
                                <div className="dc-strong">{t('dash.cadBanner', { count: cadCount })}</div>
                                <div className="dc-small">
                                    {cadRows.map((r) => r.reference_number).join(', ')}{cadRows.length ? ' · ' : ''}{t('dash.cadBannerText')}
                                </div>
                            </div>
                            <Button icon="fa-solid fa-file-signature"
                                onClick={go(cadRows.length === 1 ? `/customs-ticket-details?main_id=${cadRows[0].main_id}` : '/customs-tickets-list?f=attention')}>
                                {t('dash.cadBannerButton')}
                            </Button>
                        </div>
                    )}
                    <div className="dc-grid dc-grid-4" style={{ marginBottom: 20 }}>
                        <StatTile icon="fa-solid fa-ship" tone="teal" value={data.customs.open} label={t('dash.statOpen')} onClick={go('/customs-tickets-list?f=open')} />
                        <StatTile icon="fa-solid fa-triangle-exclamation" tone={attentionCount ? 'amber' : 'gray'} value={attentionCount}
                            label={IS_ADMIN ? t('dash.statAttentionAdmin') : t('dash.statAttentionClient')} onClick={go('/customs-tickets-list?f=attention')} />
                        <StatTile icon="fa-solid fa-shield" tone="blue" value={data.customs.with_cbsa} label={t('dash.statCbsa')} onClick={go('/customs-tickets-list?f=cbsa')} />
                        <StatTile icon="fa-solid fa-calendar-day" tone="violet" value={data.customs.containers_arriving_7d} label={t('dash.statArriving')} />
                    </div>

                    <div className="dc-layout-main">
                        <div>
                            <Card title={IS_ADMIN ? t('dash.attentionAdmin') : t('dash.attentionClient')} sub={IS_ADMIN ? t('dash.attentionSubAdmin') : t('dash.attentionSub')} tight>
                                {attentionRows.length === 0 ? (
                                    <EmptyState icon="fa-regular fa-circle-check" title={t('dash.allClear')}>{t('dash.allClearText')}</EmptyState>
                                ) : <FileRows rows={attentionRows} go={go} t={t} />}
                            </Card>

                            {staff && staff.waiting.length > 0 && (
                                <Card title={t('dash.waitingTitle')} sub={t('dash.waitingSub')} tight
                                    actions={<Button variant="ghost" size="sm" onClick={go('/customs-tickets-list?f=waiting')}>{t('common.viewAll')}</Button>}>
                                    <FileRows rows={staff.waiting} go={go} t={t} />
                                </Card>
                            )}

                            <Card title={t('dash.pipeline')} sub={t('dash.pipelineSub')} tight>
                                <ul className="dc-list-plain">
                                    {PIPELINE.map((key) => {
                                        const n = data.customs.stages[key] || 0;
                                        const max = Math.max(1, ...PIPELINE.map((k) => data.customs.stages[k] || 0));
                                        return (
                                            <li key={key} className="clickable" onClick={go(`/customs-tickets-list?f=${PIPELINE_FILTER[key]}`)}>
                                                <span style={{ flex: '0 0 170px' }} className="dc-small">{(IS_ADMIN && t(`dash.shortAdmin.${key}`, { defaultValue: '' })) || t(`dash.short.${key}`)}</span>
                                                <div className="dc-progress" style={{ flex: 1 }}>
                                                    <div style={{ width: `${(n / max) * 100}%`, background: `var(--dc-${{ teal: 'primary', gray: 'muted' }[STAGE_TONE[key]] || STAGE_TONE[key]})` }} />
                                                </div>
                                                <b style={{ width: 28, textAlign: 'right' }}>{n}</b>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </Card>

                            <Card title={t('dash.recent')} tight actions={<Button variant="ghost" size="sm" onClick={go('/customs-tickets-list')}>{t('common.viewAll')}</Button>}>
                                {data.recent_tickets.length === 0 ? (
                                    <EmptyState icon="fa-solid fa-ship" title={t('dash.noShipments')}
                                        action={<Button icon="fa-solid fa-plus" onClick={go('/create-customs-ticket')}>{IS_ADMIN ? t('common.newFile') : t('dash.submitShipment')}</Button>} />
                                ) : (
                                    <ul className="dc-list-plain">
                                        {data.recent_tickets.map((row) => (
                                            <li key={row.main_id} className="clickable" onClick={go(`/customs-ticket-details?main_id=${row.main_id}`)}>
                                                <div style={{ minWidth: 0 }}>
                                                    <div className="dc-strong">{row.reference_number}</div>
                                                    <div className="dc-small dc-muted dc-truncate">
                                                        {IS_ADMIN && `${row.company_name || row.client_name} · `}{row.container_numbers || t('dash.noContainer')} · {formatDate(row.create_date)}
                                                    </div>
                                                </div>
                                                <StageBadge stage={row.stage} label={row.stage_label} />
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </Card>
                        </div>

                        <div>
                            <Card title={t('dash.updates')} tight>
                                {data.recent_events.length === 0 ? (
                                    <EmptyState icon="fa-regular fa-bell" title={t('dash.noUpdates')} />
                                ) : (
                                    <ul className="dc-list-plain">
                                        {data.recent_events.map((e) => (
                                            <li key={e.event_id} className="clickable" onClick={go(`/customs-ticket-details?main_id=${e.main_id}`)} style={{ alignItems: 'flex-start' }}>
                                                <div style={{ minWidth: 0 }}>
                                                    <div className="dc-small dc-muted">{e.reference_number} · {timeAgo(e.created_at)}</div>
                                                    <div style={{ fontSize: 14 }}>{e.event_type === 'stage' ? t('dash.stageUpdate', { stage: stageName(e.stage, e.stage_label) }) : eventText(e.message)}</div>
                                                </div>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </Card>

                            <Card title={t('dash.other')} tight>
                                <ul className="dc-list-plain">
                                    <li className="clickable" onClick={go('/quote-list')}>
                                        <span><i className="fa-solid fa-calculator dc-muted" /> {t('dash.quotesPending')}</span><b>{data.quotes.pending}</b>
                                    </li>
                                    <li className="clickable" onClick={go('/quote-list')}>
                                        <span><i className="fa-solid fa-tag dc-muted" /> {t('dash.quotesPriced')}</span><b>{data.quotes.priced}</b>
                                    </li>
                                    {TRUCKING_ENABLED && data.trucking && (
                                        <>
                                            <li className="clickable" onClick={go('/tickets-list')}>
                                                <span><i className="fa-solid fa-truck-fast dc-muted" /> {t('dash.trucksPending')}</span><b>{data.trucking.pending_pickup}</b>
                                            </li>
                                            <li className="clickable" onClick={go('/tickets-list')}>
                                                <span><i className="fa-solid fa-route dc-muted" /> {t('dash.trucksTransit')}</span><b>{data.trucking.in_transit}</b>
                                            </li>
                                        </>
                                    )}
                                </ul>
                            </Card>
                        </div>
                    </div>
                </>
            )}
        </Page>
    );
}
