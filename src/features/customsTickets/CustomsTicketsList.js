/**
 * Customs shipments list: search, sort (newest, oldest, port ETA, rail ETA), transport
 * filter, stage chips, paging. Staff also see and filter by who the file is assigned to.
 * Rows open the shipment page.
 */
import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, EmptyState, Page, Pager, Spinner, formatDate, useDebounced } from '../../ui/components';
import { customsApi, IS_ADMIN } from './customs.api';
import { StageBadge, CbsaBadge } from './CustomsBits';
import { TRANSPORT_ICONS } from './customsMeta';
import { AssigneePicker, useAssignees } from './Assignee';

const FILTERS = [
    { key: '' },
    { key: 'open', stage: 'submitted,in_review,awaiting_client,release_requested,cbsa_exam,released,accounted' },
    { key: 'attention', attention: true },
    // Staff: files where the next step is the client's (action needed, CAD to confirm).
    ...(IS_ADMIN ? [{ key: 'waiting', waiting_client: true }] : []),
    { key: 'review', stage: 'submitted,in_review' },
    { key: 'cbsa', stage: 'release_requested,cbsa_exam' },
    { key: 'released', stage: 'released,accounted' },
    { key: 'closed', stage: 'invoiced,completed,cancelled' },
];
const SORTS = ['newest', 'oldest', 'port_eta', 'rail_eta'];
const MODES = ['marine', 'air', 'highway', 'rail'];
const SORT_KEY = 'dc.customsList.sort';

function savedSort() {
    try {
        const v = localStorage.getItem(SORT_KEY);
        return SORTS.includes(v) ? v : 'newest';
    } catch (e) {
        return 'newest';
    }
}
function rememberSort(v) {
    try {
        localStorage.setItem(SORT_KEY, v);
    } catch (e) {
        /* private window: not remembered */
    }
}

/** Port and rail ETA of a row; the one the list is sorted by is in bold. */
function EtaCell({ row, sort, t }) {
    const port = row.port_eta || row.eta;
    const rail = row.rail_eta;
    if (!port && !rail) return <span className="dc-muted">—</span>;
    const line = (kind, value) => (
        <div className={`dc-eta-line ${sort === `${kind}_eta` ? 'dc-strong' : ''}`}>
            <span className="dc-small dc-muted">{t(`list.eta.${kind}`)}</span> {formatDate(value)}
        </div>
    );
    return (
        <div>
            {port && line('port', port)}
            {rail && line('rail', rail)}
        </div>
    );
}

export default function CustomsTicketsList() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const [search, setSearch] = useState(params.get('q') || '');
    const [filter, setFilter] = useState(params.get('f') || '');
    const [sort, setSort] = useState(SORTS.includes(params.get('sort')) ? params.get('sort') : savedSort());
    const [mode, setMode] = useState(MODES.includes(params.get('mode')) ? params.get('mode') : '');
    const [assignee, setAssignee] = useState(IS_ADMIN ? params.get('who') || '' : '');
    const [page, setPage] = useState(Number(params.get('page')) || 1);
    const [result, setResult] = useState(null);
    const [error, setError] = useState('');
    const { data: staff } = useAssignees();
    const q = useDebounced(search, 300);
    const limit = 15;

    useEffect(() => {
        const f = FILTERS.find((x) => x.key === filter) || FILTERS[0];
        const next = {};
        if (q) next.q = q;
        if (filter) next.f = filter;
        if (sort !== 'newest') next.sort = sort;
        if (mode) next.mode = mode;
        if (assignee) next.who = assignee;
        if (page > 1) next.page = String(page);
        setParams(next, { replace: true });

        let alive = true;
        setResult(null);
        setError('');
        customsApi
            .list({
                page, limit, search: q || undefined, stage: f.stage, attention: f.attention, waiting_client: f.waiting_client,
                sort, transport_mode: mode || undefined, assigned_to: assignee || undefined,
            })
            .then((r) => alive && setResult(r))
            .catch((e) => alive && setError(e.message));
        return () => {
            alive = false;
        };
    }, [q, filter, sort, mode, assignee, page]); // eslint-disable-line react-hooks/exhaustive-deps

    const open = (row) => navigate(`/customs-ticket-details?main_id=${row.main_id}`);
    const newLabel = IS_ADMIN ? t('common.newFile') : t('common.newShipment');
    const narrowed = Boolean(q || filter || mode || assignee);
    const changeSort = (v) => { setSort(v); rememberSort(v); setPage(1); };
    const updateRow = (mainId, patch) => setResult((r) => r && ({ ...r, data: r.data.map((x) => (x.main_id === mainId ? { ...x, ...patch } : x)) }));
    const clearAll = () => { setSearch(''); setFilter(''); setMode(''); setAssignee(''); setPage(1); };

    return (
        <Page
            title={IS_ADMIN ? t('list.titleAdmin') : t('list.titleClient')}
            subtitle={IS_ADMIN ? t('list.subAdmin') : t('list.subClient')}
            actions={<Button icon="fa-solid fa-plus" onClick={() => navigate('/create-customs-ticket')}>{newLabel}</Button>}
        >
            <Card tight>
                <div className="dc-toolbar">
                    <div className="dc-search">
                        <i className="fa-solid fa-magnifying-glass" />
                        <input
                            className="dc-input"
                            type="search"
                            placeholder={IS_ADMIN ? t('list.searchAdmin') : t('list.search')}
                            value={search}
                            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                        />
                    </div>
                    <div className="dc-toolbar-selects">
                        <label className="dc-select-wrap">
                            <span className="dc-small dc-muted">{t('list.sortBy')}</span>
                            <select className="dc-input" value={sort} onChange={(e) => changeSort(e.target.value)}>
                                {SORTS.map((s) => <option key={s} value={s}>{t(`list.sort.${s}`)}</option>)}
                            </select>
                        </label>
                        <label className="dc-select-wrap">
                            <span className="dc-small dc-muted">{t('list.transportLabel')}</span>
                            <select className="dc-input" value={mode} onChange={(e) => { setMode(e.target.value); setPage(1); }}>
                                <option value="">{t('list.allTransport')}</option>
                                {MODES.map((m) => <option key={m} value={m}>{t(`transport.${m}`)}</option>)}
                            </select>
                        </label>
                        {IS_ADMIN && (
                            <label className="dc-select-wrap">
                                <span className="dc-small dc-muted">{t('assign.label')}</span>
                                <select className="dc-input" value={assignee} onChange={(e) => { setAssignee(e.target.value); setPage(1); }}>
                                    <option value="">{t('assign.anyone')}</option>
                                    <option value="me">{t('assign.mine')}</option>
                                    <option value="none">{t('assign.unassigned')}</option>
                                    {staff.map((s) => <option key={s.admin_id} value={String(s.admin_id)}>{s.name}</option>)}
                                </select>
                            </label>
                        )}
                    </div>
                </div>
                <div className="dc-chips">
                    {FILTERS.map((f) => (
                        <button key={f.key} type="button" className={`dc-chip ${filter === f.key ? 'active' : ''}`} onClick={() => { setFilter(f.key); setPage(1); }}>
                            {f.attention && <i className="fa-solid fa-triangle-exclamation" />}
                            {f.waiting_client && <i className="fa-regular fa-hourglass-half" />}
                            {t(`list.filter.${f.key || 'all'}`)}
                        </button>
                    ))}
                </div>
                {(sort === 'port_eta' || sort === 'rail_eta') && (
                    <div className="dc-small dc-muted" style={{ padding: '10px 16px 0' }}>
                        <i className="fa-regular fa-clock" style={{ marginRight: 6 }} />
                        {t(`list.sortHint.${sort}`)}
                    </div>
                )}
                <div style={{ marginTop: 12 }}>
                    {error && <div className="dc-alert dc-tone-red" style={{ margin: 16 }}>{error}</div>}
                    {!result && !error && <Spinner />}
                    {result && result.data.length === 0 && (
                        <EmptyState
                            icon="fa-solid fa-ship"
                            title={narrowed ? t('list.noMatch') : t('list.noneYet')}
                            action={narrowed
                                ? <Button variant="secondary" icon="fa-solid fa-xmark" onClick={clearAll}>{t('list.clearFilters')}</Button>
                                : <Button icon="fa-solid fa-plus" onClick={() => navigate('/create-customs-ticket')}>{IS_ADMIN ? t('common.newFile') : t('list.submitFirst')}</Button>}
                        >
                            {narrowed ? t('list.noMatchHint') : t('list.noneYetHint')}
                        </EmptyState>
                    )}
                    {result && result.data.length > 0 && (
                        <div style={{ overflowX: 'auto' }}>
                            <table className="dc-table">
                                <thead>
                                    <tr>
                                        <th>{t('list.col.reference')}</th>
                                        {IS_ADMIN && <th>{t('list.col.client')}</th>}
                                        <th>{t('list.col.containers')}</th>
                                        <th>{t('list.col.blccn')}</th>
                                        <th>{t('list.col.eta')}</th>
                                        <th>{t('list.col.stage')}</th>
                                        <th>{t('list.col.cbsa')}</th>
                                        {IS_ADMIN && <th>{t('list.col.assignee')}</th>}
                                    </tr>
                                </thead>
                                <tbody>
                                    {result.data.map((row) => (
                                        <tr key={row.main_id} className="clickable" onClick={() => open(row)}>
                                            <td className="dc-td-head" data-label={t('list.col.reference')}>
                                                <div className="dc-strong">
                                                    {row.transport_mode && <i className={`${TRANSPORT_ICONS[row.transport_mode]} dc-muted`} title={t(`transport.${row.transport_mode}`)} style={{ marginRight: 8 }} />}
                                                    {row.reference_number}
                                                </div>
                                                <div className="dc-small dc-muted">{formatDate(row.create_date)}</div>
                                            </td>
                                            {IS_ADMIN && (
                                                <td data-label={t('list.col.client')}>
                                                    <div>{row.company_name || row.client_name}</div>
                                                    {row.importer_name && row.importer_name !== (row.company_name || row.client_name) && (
                                                        <div className="dc-small dc-muted">{row.importer_name}</div>
                                                    )}
                                                </td>
                                            )}
                                            <td data-label={t('list.col.containers')}>
                                                <span className="dc-mono">{row.container_number || '—'}</span>
                                                {row.container_count > 1 && <span className="dc-small dc-muted"> {t('list.more', { count: row.container_count - 1 })}</span>}
                                            </td>
                                            <td data-label={t('list.col.blccnShort')}>
                                                <div className="dc-mono">{row.bill_of_lading || '—'}</div>
                                                {row.cargo_control_number && <div className="dc-small dc-muted dc-mono">{row.cargo_control_number}</div>}
                                            </td>
                                            <td data-label={t('list.col.eta')}><EtaCell row={row} sort={sort} t={t} /></td>
                                            <td data-label={t('list.col.stage')}>
                                                <StageBadge stage={row.stage} label={row.stage_label} />
                                                {row.client_replied && <div style={{ marginTop: 4 }}><Badge tone="violet" plain><i className="fa-regular fa-comment-dots" /> {t('details.clientReplied')}</Badge></div>}
                                                {row.cad_to_confirm && (
                                                    <div style={{ marginTop: 4 }}>
                                                        {IS_ADMIN
                                                            ? <Badge tone="gray" plain><i className="fa-regular fa-hourglass-half" /> {t('list.cadSent')}</Badge>
                                                            : <Badge tone="amber"><i className="fa-solid fa-file-signature" /> {t('list.cadToConfirm')}</Badge>}
                                                    </div>
                                                )}
                                            </td>
                                            <td data-label={t('list.col.cbsa')}><CbsaBadge code={row.cb_status} label={row.cb_status_label} /></td>
                                            {IS_ADMIN && (
                                                <td data-label={t('list.col.assignee')}>
                                                    <AssigneePicker
                                                        compact
                                                        mainId={row.main_id}
                                                        assignedTo={row.assigned_to}
                                                        assigneeName={row.assignee_name}
                                                        onChange={(patch) => updateRow(row.main_id, patch)}
                                                    />
                                                </td>
                                            )}
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>
                {result && result.total > 0 && <Pager page={page} limit={limit} total={result.total} onPage={setPage} />}
            </Card>
        </Page>
    );
}
