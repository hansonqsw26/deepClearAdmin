/**
 * Customs shipments list: search, sort (date, port / rail ETA, ticket status, CBSA status,
 * CAD status), filters (transport, CBSA status, CAD status, and for staff who the file is
 * assigned to), stage chips, paging. Column headers sort too (desktop). On phones the
 * filters fold behind a "Filters" button. Rows open the shipment page.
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
/** Sort choices, grouped as in the dropdown. "_desc" reverses a status sort. */
const SORT_GROUPS = [
    { key: 'date', sorts: ['newest', 'oldest'] },
    { key: 'arrival', sorts: ['port_eta', 'rail_eta'] },
    { key: 'status', sorts: ['stage', 'stage_desc', 'cbsa', 'cbsa_desc', 'cad', 'cad_desc'] },
];
const SORTS = SORT_GROUPS.flatMap((g) => g.sorts);
const MODES = ['marine', 'air', 'highway', 'rail'];
const CBSA_GROUPS = ['hold', 'waiting', 'released', 'none'];
const CAD_STATES = ['pending', 'none', 'confirmed'];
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
/** "cbsa_desc" -> { sort: 'cbsa', dir: 'desc' } as the API takes it. */
function apiSort(value) {
    return value.endsWith('_desc') ? { sort: value.slice(0, -5), dir: 'desc' } : { sort: value, dir: undefined };
}
const pick = (value, allowed) => (allowed.includes(value) ? value : '');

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

/** CBSA status of the whole file; "1 of 3 released" when only some containers are. */
function CbsaCell({ row, t }) {
    const code = row.cbsa_code !== undefined ? row.cbsa_code : row.cb_status;
    const label = row.cbsa_code !== undefined ? row.cbsa_code_label : row.cb_status_label;
    const partly = row.container_count > 1 && row.cbsa_group !== 'released' && row.cbsa_released > 0;
    return (
        <div>
            <CbsaBadge code={code} label={label} />
            {partly && <div className="dc-small dc-muted" style={{ marginTop: 4 }}>{t('list.partReleased', { released: row.cbsa_released, total: row.container_count })}</div>}
        </div>
    );
}

/** Where the customs entry (CAD) stands: none yet, sent and waiting for the client, confirmed. */
function CadCell({ row, t }) {
    const state = row.cad_state || (row.cad_to_confirm ? 'pending' : null);
    if (state === 'confirmed') return <Badge tone="green">{t('list.cad.confirmed')}</Badge>;
    if (state === 'pending' && row.cad_to_confirm) {
        return IS_ADMIN
            ? <Badge tone="gray" plain><i className="fa-regular fa-hourglass-half" /> {t('list.cadSent')}</Badge>
            : <Badge tone="amber"><i className="fa-solid fa-file-signature" /> {t('list.cadToConfirm')}</Badge>;
    }
    if (state === 'pending') return <Badge tone="gray" plain>{t('list.cad.sent')}</Badge>;
    if (state === 'none') return <span className="dc-small dc-muted">{t('list.cad.none')}</span>;
    return null;
}

/**
 * Button in a column header that sorts the list. `first` / `second` are the sort values for
 * each direction (second may be omitted for one-way sorts); clicking the active one flips it.
 * `downFirst`: the first direction reads as "down" (newest first).
 */
function SortButton({ label, first, second, downFirst, sort, onSort, t }) {
    const active = sort === first || sort === second;
    const next = sort === first && second ? second : first;
    let icon = 'fa-solid fa-sort';
    if (active) icon = (sort === first) === Boolean(downFirst) ? 'fa-solid fa-sort-down' : 'fa-solid fa-sort-up';
    return (
        <button
            type="button"
            className={`dc-th-sort ${active ? 'active' : ''}`}
            onClick={() => onSort(next)}
            title={t(`list.sort.${next}`)}
            aria-label={`${label}: ${t(`list.sort.${next}`)}`}
        >
            {label} <i className={icon} aria-hidden="true" />
        </button>
    );
}

export default function CustomsTicketsList() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const [search, setSearch] = useState(params.get('q') || '');
    const [filter, setFilter] = useState(params.get('f') || '');
    const [sort, setSort] = useState(SORTS.includes(params.get('sort')) ? params.get('sort') : savedSort());
    const [mode, setMode] = useState(pick(params.get('mode'), MODES));
    const [cbsa, setCbsa] = useState(pick(params.get('cbsa'), CBSA_GROUPS));
    const [cad, setCad] = useState(pick(params.get('cad'), CAD_STATES));
    const [assignee, setAssignee] = useState(IS_ADMIN ? params.get('who') || '' : '');
    const [page, setPage] = useState(Number(params.get('page')) || 1);
    const [result, setResult] = useState(null);
    const [error, setError] = useState('');
    const [filtersOpen, setFiltersOpen] = useState(false);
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
        if (cbsa) next.cbsa = cbsa;
        if (cad) next.cad = cad;
        if (assignee) next.who = assignee;
        if (page > 1) next.page = String(page);
        setParams(next, { replace: true });

        let alive = true;
        setResult(null);
        setError('');
        customsApi
            .list({
                page, limit, search: q || undefined, stage: f.stage, attention: f.attention, waiting_client: f.waiting_client,
                ...apiSort(sort), transport_mode: mode || undefined, assigned_to: assignee || undefined,
                cbsa_status: cbsa || undefined, cad_state: cad || undefined,
            })
            .then((r) => alive && setResult(r))
            .catch((e) => alive && setError(e.message));
        return () => {
            alive = false;
        };
    }, [q, filter, sort, mode, cbsa, cad, assignee, page]); // eslint-disable-line react-hooks/exhaustive-deps

    const open = (row) => navigate(`/customs-ticket-details?main_id=${row.main_id}`);
    const newLabel = IS_ADMIN ? t('common.newFile') : t('common.newShipment');
    const narrowed = Boolean(q || filter || mode || cbsa || cad || assignee);
    const changeSort = (v) => { setSort(v); rememberSort(v); setPage(1); };
    const setAnd1 = (setter) => (e) => { setter(e.target.value); setPage(1); };
    const updateRow = (mainId, patch) => setResult((r) => r && ({ ...r, data: r.data.map((x) => (x.main_id === mainId ? { ...x, ...patch } : x)) }));
    const clearAll = () => { setSearch(''); setFilter(''); setMode(''); setCbsa(''); setCad(''); setAssignee(''); setPage(1); };
    const activeFilters = [mode, cbsa, cad, assignee].filter(Boolean).length;
    const sortHint = t(`list.sortHint.${sort}`, { defaultValue: '' });
    const sortBtn = (label, first, second, downFirst) => <SortButton label={label} first={first} second={second} downFirst={downFirst} sort={sort} onSort={changeSort} t={t} />;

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
                    <div className="dc-list-sortrow">
                        <label className="dc-select-wrap">
                            <span className="dc-small dc-muted">{t('list.sortBy')}</span>
                            <select className="dc-input" value={sort} onChange={(e) => changeSort(e.target.value)}>
                                {SORT_GROUPS.map((g) => (
                                    <optgroup key={g.key} label={t(`list.sortGroup.${g.key}`)}>
                                        {g.sorts.map((s) => <option key={s} value={s}>{t(`list.sort.${s}`)}</option>)}
                                    </optgroup>
                                ))}
                            </select>
                        </label>
                        <button
                            type="button"
                            className={`dc-filter-toggle ${filtersOpen ? 'open' : ''}`}
                            aria-expanded={filtersOpen}
                            onClick={() => setFiltersOpen((v) => !v)}
                        >
                            <i className="fa-solid fa-sliders" /> {t('list.filters')}
                            {activeFilters > 0 && <span className="n">{activeFilters}</span>}
                        </button>
                    </div>
                    <div className={`dc-toolbar-selects dc-list-filters ${filtersOpen ? 'open' : ''}`}>
                        <label className="dc-select-wrap">
                            <span className="dc-small dc-muted">{t('list.cbsaLabel')}</span>
                            <select className={`dc-input ${cbsa ? 'dc-input-set' : ''}`} value={cbsa} onChange={setAnd1(setCbsa)}>
                                <option value="">{t('list.allCbsa')}</option>
                                {CBSA_GROUPS.map((g) => <option key={g} value={g}>{t(`list.cbsaFilter.${g}`)}</option>)}
                            </select>
                        </label>
                        <label className="dc-select-wrap">
                            <span className="dc-small dc-muted">{t('list.cadLabel')}</span>
                            <select className={`dc-input ${cad ? 'dc-input-set' : ''}`} value={cad} onChange={setAnd1(setCad)}>
                                <option value="">{t('list.allCad')}</option>
                                {CAD_STATES.map((s) => (
                                    <option key={s} value={s}>{t(`list.cadFilter.${s === 'pending' && IS_ADMIN ? 'pendingAdmin' : s}`)}</option>
                                ))}
                            </select>
                        </label>
                        <label className="dc-select-wrap">
                            <span className="dc-small dc-muted">{t('list.transportLabel')}</span>
                            <select className={`dc-input ${mode ? 'dc-input-set' : ''}`} value={mode} onChange={setAnd1(setMode)}>
                                <option value="">{t('list.allTransport')}</option>
                                {MODES.map((m) => <option key={m} value={m}>{t(`transport.${m}`)}</option>)}
                            </select>
                        </label>
                        {IS_ADMIN && (
                            <label className="dc-select-wrap">
                                <span className="dc-small dc-muted">{t('assign.label')}</span>
                                <select className={`dc-input ${assignee ? 'dc-input-set' : ''}`} value={assignee} onChange={setAnd1(setAssignee)}>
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
                    {narrowed && (
                        <button type="button" className="dc-link-btn" onClick={clearAll}>
                            <i className="fa-solid fa-xmark" /> {t('list.clearFilters')}
                        </button>
                    )}
                </div>
                {sortHint && (
                    <div className="dc-small dc-muted dc-sort-hint">
                        <i className={sort.endsWith('_eta') ? 'fa-regular fa-clock' : 'fa-solid fa-arrow-down-short-wide'} />
                        <span>{sortHint}</span>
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
                            <table className="dc-table dc-list-table">
                                <thead>
                                    <tr>
                                        <th>
                                            {sortBtn(t('list.col.reference'), 'newest', 'oldest', true)}
                                            {IS_ADMIN && <span className="dc-th-sep">· {t('list.col.client')}</span>}
                                        </th>
                                        <th>{t('list.col.containers')}</th>
                                        <th>{sortBtn(t('list.col.eta'), 'port_eta')}</th>
                                        <th>{sortBtn(t('list.col.stage'), 'stage', 'stage_desc')}</th>
                                        <th>
                                            {sortBtn(t('list.col.cbsa'), 'cbsa', 'cbsa_desc')}
                                            <span className="dc-th-sep">·</span>
                                            {sortBtn(t('list.col.cad'), 'cad', 'cad_desc')}
                                        </th>
                                        {IS_ADMIN && <th>{t('list.col.assignee')}</th>}
                                    </tr>
                                </thead>
                                <tbody>
                                    {result.data.map((row) => (
                                        <tr key={row.main_id} className="clickable" onClick={() => open(row)}>
                                            <td className="dc-td-head" data-label={t('list.col.reference')}>
                                                <div>
                                                    <div className="dc-strong">
                                                        {row.transport_mode && <i className={`${TRANSPORT_ICONS[row.transport_mode]} dc-muted`} title={t(`transport.${row.transport_mode}`)} style={{ marginRight: 8 }} />}
                                                        {row.reference_number}
                                                    </div>
                                                    {IS_ADMIN && (
                                                        <div className="dc-list-client">
                                                            {row.company_name || row.client_name}
                                                            {row.importer_name && row.importer_name !== (row.company_name || row.client_name) && (
                                                                <span className="dc-muted"> · {row.importer_name}</span>
                                                            )}
                                                        </div>
                                                    )}
                                                    {IS_ADMIN && row.note && (
                                                        <div className="dc-list-note" title={row.note} data-testid="list-note">
                                                            <i className="fa-regular fa-note-sticky" aria-label={t('details.note')} />
                                                            <span>{row.note}</span>
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="dc-small dc-muted dc-nowrap">{formatDate(row.create_date)}</div>
                                            </td>
                                            <td data-label={t('list.col.containers')}>
                                                <div>
                                                    <div>
                                                        <span className="dc-mono">{row.container_number || '—'}</span>
                                                        {row.container_count > 1 && <span className="dc-small dc-muted"> {t('list.more', { count: row.container_count - 1 })}</span>}
                                                    </div>
                                                    {row.bill_of_lading && (
                                                        <div className="dc-small dc-muted" title={row.cargo_control_number ? `${t('list.col.blccnShort')}: ${row.bill_of_lading} · ${row.cargo_control_number}` : undefined}>
                                                            {t('list.bl')} <span className="dc-mono">{row.bill_of_lading}</span>
                                                        </div>
                                                    )}
                                                </div>
                                            </td>
                                            <td data-label={t('list.col.eta')}><EtaCell row={row} sort={sort} t={t} /></td>
                                            <td data-label={t('list.col.stage')}>
                                                <StageBadge stage={row.stage} label={row.stage_label} />
                                                {row.client_replied && <div style={{ marginTop: 4 }}><Badge tone="violet" plain><i className="fa-regular fa-comment-dots" /> {t('details.clientReplied')}</Badge></div>}
                                            </td>
                                            <td data-label={t('list.col.cbsaCad')}>
                                                <div className="dc-list-status">
                                                    <CbsaCell row={row} t={t} />
                                                    <CadCell row={row} t={t} />
                                                </div>
                                            </td>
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
