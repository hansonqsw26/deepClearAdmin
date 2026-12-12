/**
 * New customs shipment, short form. Only what opens the file is asked for:
 * how it ships, the importer, the B/L (or CCN) and the container numbers.
 * Documents are optional here: one slot each for the commercial invoice, the
 * packing list and the bill of lading, plus "Other" for anything else.
 * Ocean shipments say where they are going; going past Vancouver means rail,
 * so the client can name the railway (CN / CPKC) and the rail ETA is tracked.
 * Routing details sit behind "More details"; everything else (shipper, goods,
 * value, POA, transaction number) is collected on the shipment page when the
 * work needs it. The filing itself is done in Candata.
 * Admins pick the client and may also enter the transaction number.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { docName } from '../../i18n';
import { Button, Card, DropZone, Field, Page, useToast } from '../../ui/components';
import { customsApi, importersApi, IS_ADMIN } from './customs.api';
import { PoaBadge, canManageAccounts, poaNeedsAction } from './Importers';
import { PortOfEntryField } from './CustomsBits';
import { COUNTRIES, TRANSPORT_ICONS, TRANSPORT_LABELS, checkContainer, countryName, useCustomsOptions } from './customsMeta';

const ISO_MODES = ['marine', 'rail'];
const CORE_DOCS = ['commercial invoice', 'packing list', 'bill of lading'];
const CORE_ICONS = { 'commercial invoice': 'fa-solid fa-file-invoice-dollar', 'packing list': 'fa-solid fa-boxes-stacked', 'bill of lading': 'fa-solid fa-file-contract' };

/** Where an ocean container goes. Vancouver is local delivery; the rest go inland by rail. */
export const DESTINATIONS = [
    { key: 'vancouver', value: 'Vancouver, BC' },
    { key: 'toronto', value: 'Toronto, ON' },
    { key: 'montreal', value: 'Montreal, QC' },
    { key: 'calgary', value: 'Calgary, AB' },
    { key: 'edmonton', value: 'Edmonton, AB' },
    { key: 'winnipeg', value: 'Winnipeg, MB' },
];
export const RAILWAYS = ['CN', 'CPKC'];
/** True when an ocean container goes past the port by train (anything but Vancouver). */
export const goesByRail = (destination) => !!String(destination || '').trim() && !/^vancouver\b/i.test(String(destination).trim());

const INITIAL = {
    transport_mode: 'marine', bill_of_lading: '', cargo_control_number: '', carrier_name: '', vessel_name: '',
    port_of_entry: '', origin_country: '', consignee_name: '', consignee_address: '', importer_bn: '',
    goods_description: '',
};

/** Document type from a file name; unknown files take the first core document still missing. */
const GUESS = [
    [/invoice|\binv\b|\bci\b|发票/i, 'commercial invoice'],
    [/packing|\bpl\b|装箱/i, 'packing list'],
    [/arrival|\ban\b|到货/i, 'arrival notice'],
    [/lading|\bb ?l\b|\bmbl\b|\bhbl\b|waybill|\bawb\b|提单/i, 'bill of lading'],
    [/origin|\bcoo\b|\bco\b|原产地/i, 'certificate of origin'],
    [/permit|cfia|licen[cs]e|许可/i, 'permit'],
];
export function guessDocType(name, taken = []) {
    const plain = String(name).replace(/\.[a-z0-9]+$/i, '').replace(/[_\-.()[\]/]+/g, ' ');
    const hit = GUESS.find(([re]) => re.test(plain));
    if (hit) return hit[1];
    return CORE_DOCS.find((k) => !taken.includes(k)) || 'other';
}

/**
 * Container numbers pasted from a B/L or arrival notice: one per line, or with
 * spaces / commas between, "MSCU 123456-6" style included. Returns unique numbers
 * and the bits that are not container numbers.
 */
export function parseContainers(text) {
    const upper = String(text || '').toUpperCase();
    const re = /[A-Z]{4}\s?\d{6}\s?-?\s?\d/g;
    const numbers = [];
    for (const m of upper.match(re) || []) {
        const n = m.replace(/[\s-]/g, '');
        if (!numbers.includes(n)) numbers.push(n);
    }
    const bad = upper.replace(re, ' ').split(/[\s,;/]+/).filter(Boolean);
    return { numbers, bad };
}

const normalize = (v) => String(v || '').toUpperCase().replace(/[\s-]/g, '');

/**
 * Container numbers, one row each. Enter adds a row, pasting several numbers
 * (from a B/L, a spreadsheet column, an email) fills one row per number, and
 * each row shows at once whether the number looks right.
 */
function ContainerRows({ rows, setRows, error, onEdit }) {
    const { t } = useTranslation();
    const refs = useRef([]);
    const focusRow = useRef(null);
    useEffect(() => {
        if (focusRow.current === null) return;
        const el = refs.current[focusRow.current];
        if (el) el.focus();
        focusRow.current = null;
    });

    const seen = {};
    const numbers = rows.map(normalize);
    const update = (next, focus) => { setRows(next.length ? next : ['']); if (focus !== undefined) focusRow.current = focus; onEdit(); };
    const change = (i, v) => update(rows.map((r, j) => (j === i ? v.toUpperCase() : r)));
    const remove = (i) => update(rows.filter((_, j) => j !== i), Math.max(0, i - 1));
    const add = (after = rows.length - 1) => {
        // An empty last row is already there for the next number.
        if (after === rows.length - 1 && !rows[after].trim()) { if (refs.current[after]) refs.current[after].focus(); return; }
        update([...rows.slice(0, after + 1), '', ...rows.slice(after + 1)], after + 1);
    };
    const paste = (i) => (e) => {
        const text = e.clipboardData.getData('text');
        const { numbers: found } = parseContainers(text);
        if (found.length < 2 && !/[\n,;]/.test(text.trim())) return; // one number: let the input take it
        e.preventDefault();
        const before = rows.slice(0, i);
        const current = rows[i].trim() ? [rows[i]] : [];
        const after = rows.slice(i + 1);
        const have = [...before, ...current, ...after].map(normalize);
        const fresh = found.filter((n) => !have.includes(n));
        update([...before, ...current, ...fresh, ...after], Math.max(0, before.length + current.length + fresh.length - 1));
        const { bad } = parseContainers(text);
        if (bad.length) onEdit(t('create.err.notContainers', { list: bad.slice(0, 3).join(', ') }));
    };

    const filled = numbers.filter(Boolean);
    return (
        <div className={`dc-field dc-span-2 ${error ? 'has-error' : ''}`} data-testid="container-rows">
            <label htmlFor="container-0">{t('create.containerNumbers')} <span className="req">*</span></label>
            <div className="dc-crow-list">
                {rows.map((r, i) => {
                    const n = numbers[i];
                    const dup = n && seen[n];
                    if (n) seen[n] = true;
                    const check = dup ? { error: t('create.containerTwice') } : checkContainer(n);
                    const tone = !n ? '' : check.error ? 'red' : check.warning ? 'amber' : 'green';
                    return (
                        <div key={i} className="dc-crow">
                            <span className="dc-crow-n">{i + 1}</span>
                            <div style={{ flex: '1 1 auto', minWidth: 0 }}>
                                <div className={`dc-crow-box ${tone}`}>
                                    <input id={`container-${i}`} ref={(el) => { refs.current[i] = el; }} className="dc-input dc-input-upper dc-mono"
                                        name={`container_${i}`} aria-label={`${t('create.containerNumbers')} ${i + 1}`} autoComplete="off" autoCapitalize="characters"
                                        spellCheck={false} maxLength={16} value={r} placeholder={i === 0 ? 'MSCU1234566' : ''}
                                        onChange={(e) => change(i, e.target.value)} onPaste={paste(i)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter') { e.preventDefault(); add(i); }
                                            if (e.key === 'Backspace' && !r && rows.length > 1) { e.preventDefault(); remove(i); }
                                        }} />
                                    {tone && <i className={`dc-crow-icon ${tone === 'green' ? 'fa-solid fa-circle-check' : tone === 'amber' ? 'fa-solid fa-triangle-exclamation' : 'fa-solid fa-circle-xmark'}`} />}
                                </div>
                                {n && (check.error || check.warning) && <div className={`dc-small dc-crow-msg ${tone}`}>{check.error || check.warning}</div>}
                            </div>
                            {rows.length > 1 && (
                                <button type="button" className="dc-crow-x" aria-label={t('create.removeContainer', { n: i + 1 })} onClick={() => remove(i)}>
                                    <i className="fa-solid fa-xmark" />
                                </button>
                            )}
                        </div>
                    );
                })}
            </div>
            <div className="dc-crow-foot">
                <Button variant="secondary" size="sm" icon="fa-solid fa-plus" onClick={() => add()}>{t('create.addContainer')}</Button>
                {filled.length > 0 && <span className="dc-small dc-muted">{t('create.containersFound', { count: new Set(filled).size })}</span>}
            </div>
            {error ? <div className="dc-error">{error}</div> : <div className="dc-hint">{t('create.containerRowsHint')}</div>}
        </div>
    );
}

export default function CreateCustomsTicket() {
    const { t } = useTranslation();
    const navigate = useNavigate();
    const toast = useToast();
    const options = useCustomsOptions();
    const [clients, setClients] = useState([]);
    const [clientId, setClientId] = useState('');
    const [shipment, setShipment] = useState(INITIAL);
    const [containerRows, setContainerRows] = useState(['']);
    const [unit, setUnit] = useState(''); // air / truck: ULD or trailer number
    const [eta, setEta] = useState('');
    const [destination, setDestination] = useState('');
    const [destKey, setDestKey] = useState(''); // marine: a DESTINATIONS key, 'other' or ''
    const [railCarrier, setRailCarrier] = useState(''); // marine past Vancouver: CN / CPKC / '' (not sure)
    const [txn, setTxn] = useState(''); // admin: one customs entry for every container
    const [note, setNote] = useState('');
    const [files, setFiles] = useState([]); // [{ file, type }]
    const [more, setMore] = useState(false);
    const [errors, setErrors] = useState({});
    const [saving, setSaving] = useState(false);
    const [progress, setProgress] = useState('');
    const [importers, setImporters] = useState(null); // null = not loaded
    const [importerId, setImporterId] = useState('');

    const mode = shipment.transport_mode;
    const iso = ISO_MODES.includes(mode);
    const containerNumbers = [...new Set(containerRows.map(normalize).filter(Boolean))];
    const marine = mode === 'marine';
    const finalDestination = marine && destKey && destKey !== 'other' ? DESTINATIONS.find((d) => d.key === destKey).value : destination.trim();
    const byRail = marine && goesByRail(finalDestination);
    const pickDestination = (key) => {
        setDestKey(key);
        if (key !== 'other') setDestination('');
        if (key === 'vancouver') setRailCarrier('');
    };

    useEffect(() => {
        if (!IS_ADMIN) return;
        customsApi.clients().then((r) => setClients(r.data || [])).catch((e) => toast.error(e.message));
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // The importers on file for this client; the default one is picked and filled in.
    const fillFrom = (imp) => setShipment((s) => ({
        ...s,
        consignee_name: imp ? imp.legal_name : '',
        consignee_address: imp ? imp.address || '' : '',
        importer_bn: imp ? imp.importer_bn : '',
    }));
    useEffect(() => {
        setImporters(null);
        setImporterId('');
        if (IS_ADMIN && !clientId) return;
        importersApi.list(IS_ADMIN ? Number(clientId) : undefined).then((r) => {
            const list = r.data || [];
            setImporters(list);
            const first = list.find((i) => i.is_default) || list[0];
            if (first) { setImporterId(String(first.importer_id)); fillFrom(first); } else if (IS_ADMIN) fillFrom(null);
        }).catch(() => setImporters([]));
    }, [clientId]); // eslint-disable-line react-hooks/exhaustive-deps

    const importer = (importers || []).find((i) => String(i.importer_id) === importerId) || null;
    const pickImporter = (e) => {
        const id = e.target.value;
        setImporterId(id);
        setErrors((x) => ({ ...x, importer_id: undefined, importer_bn: undefined, consignee_name: undefined }));
        fillFrom((importers || []).find((i) => String(i.importer_id) === id) || null);
    };

    // Clients with no importer profile yet: start from the company details saved on their account.
    useEffect(() => {
        const acc = !IS_ADMIN && options && options.account;
        if (!acc || !importers || importers.length) return;
        setShipment((s) => ({
            ...s,
            consignee_name: s.consignee_name || acc.company_name || '',
            consignee_address: s.consignee_address || acc.address || '',
            importer_bn: s.importer_bn || acc.importer_bn || '',
        }));
    }, [options, importers]);

    const set = (field) => (e) => {
        const value = e.target.value;
        setShipment((s) => ({ ...s, [field]: value }));
        // The B/L and CCN are either-or, so typing one clears the error on the other.
        setErrors((x) => ({ ...x, [field]: undefined, ...(field === 'cargo_control_number' ? { bill_of_lading: undefined } : {}) }));
    };

    // Files dropped on a slot take that slot's type; "Other" files get a type from the name.
    const addFiles = (type) => (list) => setFiles((current) => [
        ...current,
        ...Array.from(list).map((file) => ({ file, type: type || guessDocType(file.name, CORE_DOCS), slot: type || 'other' })),
    ]);
    const removeFile = (file) => setFiles((x) => x.filter((f) => f !== file));
    const otherTypes = options ? options.document_types.filter((d) => d.requirement !== 'broker' && !CORE_DOCS.includes(d.key)) : [];

    function validate() {
        const e = {};
        if (IS_ADMIN && !clientId) e.client_id = t('create.err.client');
        if (!shipment.bill_of_lading.trim() && !shipment.cargo_control_number.trim()) e.bill_of_lading = mode === 'air' ? t('create.err.awbOrCcn') : t('create.err.blOrCcn');
        if (shipment.importer_bn && !/^\d{9}RM\d{4}$/i.test(shipment.importer_bn.replace(/\s/g, ''))) e.importer_bn = t('create.err.bn');
        if (shipment.cargo_control_number && !/^[A-Z0-9]{4}[A-Z0-9-]{1,21}$/i.test(shipment.cargo_control_number.trim())) e.cargo_control_number = t('create.err.ccn');
        if (iso) {
            const typed = containerRows.map(normalize).filter(Boolean);
            if (!typed.length) e.containers = t('create.err.containers');
            else if (typed.length !== containerNumbers.length) e.containers = t('create.err.containersTwice');
            else {
                const wrong = containerNumbers.find((n) => checkContainer(n).error);
                if (wrong) e.containers = `${wrong}: ${checkContainer(wrong).error}`;
            }
        }
        if (IS_ADMIN && txn && !/^\d{14}$/.test(txn.replace(/\s/g, ''))) e.transaction_number = t('create.err.txn');
        if (e.transaction_number) setMore(true);
        setErrors(e);
        return e;
    }

    async function submit(ev) {
        ev.preventDefault();
        const e = validate();
        if (Object.keys(e).length) {
            toast.error(t('create.fixFields'));
            setTimeout(() => {
                const first = document.querySelector('.dc-field.has-error');
                if (first) first.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 50);
            return;
        }
        setSaving(true);
        try {
            setProgress(t('create.creating'));
            const numbers = iso ? containerNumbers : [unit.trim()];
            const body = {
                note: note.trim() || undefined,
                shipment: { ...shipment, importer_id: importers && importers.length ? (importerId ? Number(importerId) : null) : undefined },
                containers: numbers.map((n) => ({
                    container_number: n,
                    eta: eta ? eta.replace('T', ' ') : undefined,
                    destination: finalDestination || undefined,
                    ...(byRail && railCarrier ? { rail_carrier: railCarrier } : {}),
                    ...(IS_ADMIN && txn ? { transaction_number: txn } : {}),
                })),
            };
            if (IS_ADMIN) body.client_id = Number(clientId);
            const created = await customsApi.create(body);

            let failed = 0;
            for (let i = 0; i < files.length; i += 1) {
                setProgress(t('create.uploading', { n: i + 1, total: files.length }));
                try {
                    await customsApi.upload(created.cb_id, files[i].type, files[i].file);
                } catch (err) {
                    failed += 1;
                }
            }
            if (failed) toast.error(t('create.uploadFailed', { count: failed }));
            toast.success(t('create.submitted', { ref: created.reference_number }));
            navigate(`/customs-ticket-details?main_id=${created.main_id}`, { replace: true });
        } catch (err) {
            const fieldErrors = { ...(err.fields || {}) };
            // Container errors come back per container (containers.0.container_number): show them on the box.
            const bad = Object.keys(fieldErrors).find((k) => k.startsWith('containers.'));
            if (bad) fieldErrors.containers = fieldErrors[bad];
            setErrors(fieldErrors);
            toast.error(err.message);
        } finally {
            setSaving(false);
            setProgress('');
        }
    }

    const err = (k) => errors[k];
    const modes = (options && options.transport_modes) || ['marine', 'air', 'rail', 'highway'];
    const blLabel = mode === 'air' ? t('field.awb') : t('field.bl');

    return (
        <Page
            title={IS_ADMIN ? t('create.titleAdmin') : t('create.titleClient')}
            subtitle={t('create.subtitleQuick')}
            back={{ label: t('create.back'), onClick: () => navigate('/customs-tickets-list') }}
        >
            <form onSubmit={submit} noValidate>
                <div className="dc-layout-main">
                    <div>
                        <Card title={t('create.basics')} sub={t('create.basicsSub')}>
                            {IS_ADMIN && (
                                <div style={{ marginBottom: 16 }}>
                                    <Field label={t('field.client')} required name="client_id" as="select" value={clientId} error={err('client_id')}
                                        onChange={(e) => { setClientId(e.target.value); setErrors((x) => ({ ...x, client_id: undefined })); }}
                                        options={[{ value: '', label: t('field.chooseClient') }, ...clients.map((c) => ({ value: c.client_id, label: c.company_name ? `${c.company_name} (${c.client_name})` : c.client_name }))]} />
                                </div>
                            )}

                            <div className="dc-field" style={{ marginBottom: 16 }}>
                                <label>{t('field.howShipped')}</label>
                                <div className="dc-chips" style={{ padding: 0 }}>
                                    {modes.map((m) => (
                                        <button key={m} type="button" className={`dc-chip ${mode === m ? 'active' : ''}`}
                                            onClick={() => { setShipment((s) => ({ ...s, transport_mode: m })); setErrors((x) => ({ ...x, containers: undefined })); }}>
                                            <i className={TRANSPORT_ICONS[m]} /> {TRANSPORT_LABELS[m]}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            {importers && importers.length > 0 ? (
                                <div style={{ marginBottom: 16 }}>
                                    <Field label={t('create.importer')} required name="importer_id" as="select" value={importerId} onChange={pickImporter} error={err('importer_id')}
                                        options={[...importers.map((i) => ({ value: String(i.importer_id), label: `${i.legal_name} · ${i.importer_bn}` })), { value: '', label: t('create.importerOther') }]} />
                                    {importer && (
                                        <div className="dc-importer-pick">
                                            <div>
                                                <div className="dc-strong">{importer.legal_name}</div>
                                                <div className="dc-small dc-mono">{importer.importer_bn}</div>
                                            </div>
                                            <div style={{ textAlign: 'right' }}><PoaBadge importer={importer} /></div>
                                        </div>
                                    )}
                                    {importer && poaNeedsAction(importer.poa_state) && (
                                        <div className="dc-alert dc-tone-amber" style={{ marginTop: 8 }}>
                                            <i className="fa-solid fa-file-signature" />{' '}
                                            {IS_ADMIN ? t(`create.poaStaff.${importer.poa_state}`) : t(`create.poaLater.${importer.poa_state}`)}{' '}
                                            {!IS_ADMIN && <Link className="dc-strong" style={{ textDecoration: 'underline' }} to="/importers">{t('create.poaOpenImporters')}</Link>}
                                            {canManageAccounts() && <Link className="dc-strong" style={{ textDecoration: 'underline' }} to={`/client-accounts?client=${clientId}`}>{t('create.poaOpenClient')}</Link>}
                                        </div>
                                    )}
                                </div>
                            ) : null}
                            {importers && (!importers.length || !importer) && (
                                <div className="dc-grid dc-grid-2" style={{ marginBottom: 16 }}>
                                    <Field label={t('create.importerName')} name="consignee_name" value={shipment.consignee_name} onChange={set('consignee_name')} error={err('consignee_name')} />
                                    <Field label={t('field.importerBn')} name="importer_bn" upper value={shipment.importer_bn} onChange={set('importer_bn')}
                                        error={err('importer_bn')} placeholder="123456789RM0001" hint={t('create.bnLater')} />
                                </div>
                            )}

                            <div className="dc-grid dc-grid-2">
                                <Field label={blLabel} name="bill_of_lading" upper value={shipment.bill_of_lading} onChange={set('bill_of_lading')}
                                    error={err('bill_of_lading')} placeholder={t('field.blPlaceholder')} hint={t('create.blHint')} />
                                <Field label={t('field.ccn')} name="cargo_control_number" upper value={shipment.cargo_control_number}
                                    onChange={set('cargo_control_number')} error={err('cargo_control_number')} hint={t('create.ccnLater')} />
                                {iso ? (
                                    <ContainerRows rows={containerRows} setRows={setContainerRows} error={err('containers')}
                                        onEdit={(msg) => setErrors((x) => ({ ...x, containers: msg || undefined }))} />
                                ) : (
                                    <Field label={mode === 'air' ? t('field.uld') : t('create.trailer')} name="unit" upper value={unit}
                                        onChange={(e) => setUnit(e.target.value)} hint={t('create.unitOptional')} />
                                )}
                            </div>

                            {marine && (
                                <div className="dc-field" style={{ marginTop: 16, marginBottom: 0 }} data-testid="destination">
                                    <label>{t('create.destination')}</label>
                                    <div className="dc-chips" style={{ padding: 0 }}>
                                        {DESTINATIONS.map((d) => (
                                            <button key={d.key} type="button" className={`dc-chip ${destKey === d.key ? 'active' : ''}`} aria-pressed={destKey === d.key}
                                                onClick={() => pickDestination(destKey === d.key ? '' : d.key)}>
                                                {d.key === 'vancouver' && <i className="fa-solid fa-anchor" />} {t(`create.dest.${d.key}`)}
                                            </button>
                                        ))}
                                        <button type="button" className={`dc-chip ${destKey === 'other' ? 'active' : ''}`} aria-pressed={destKey === 'other'}
                                            onClick={() => pickDestination(destKey === 'other' ? '' : 'other')}>
                                            {t('create.dest.other')}
                                        </button>
                                    </div>
                                    {destKey === 'other' && (
                                        <input className="dc-input" style={{ marginTop: 8 }} name="destination" aria-label={t('create.destination')} maxLength={100}
                                            value={destination} onChange={(e) => setDestination(e.target.value)} placeholder={t('create.destOtherPlaceholder')} />
                                    )}
                                    <div className="dc-hint">{destKey === 'vancouver' ? t('create.destLocal') : t('create.destHint')}</div>

                                    {byRail && (
                                        <div style={{ marginTop: 12 }} data-testid="railway">
                                            <label>{t('create.railway')}</label>
                                            <div className="dc-chips" style={{ padding: 0 }}>
                                                {RAILWAYS.map((r) => (
                                                    <button key={r} type="button" className={`dc-chip ${railCarrier === r ? 'active' : ''}`} aria-pressed={railCarrier === r}
                                                        onClick={() => setRailCarrier(railCarrier === r ? '' : r)}>
                                                        <i className="fa-solid fa-train" /> {r}
                                                    </button>
                                                ))}
                                                <button type="button" className={`dc-chip ${railCarrier === '' ? 'active' : ''}`} aria-pressed={railCarrier === ''}
                                                    onClick={() => setRailCarrier('')}>
                                                    {t('common.notSure')}
                                                </button>
                                            </div>
                                            <div className="dc-hint">{t('create.railwayHint')}</div>
                                        </div>
                                    )}
                                </div>
                            )}
                        </Card>

                        <Card title={t('create.moreDetails')} sub={t('create.moreDetailsSub')}
                            actions={<Button variant="secondary" size="sm" icon={more ? 'fa-solid fa-chevron-up' : 'fa-solid fa-chevron-down'} onClick={() => setMore((m) => !m)}>
                                {more ? t('create.hideMore') : t('create.showMore')}
                            </Button>}>
                            {more ? (
                                <div className="dc-grid dc-grid-2">
                                    <Field label={t('field.carrier')} name="carrier_name" value={shipment.carrier_name} onChange={set('carrier_name')} placeholder={t('field.carrierPlaceholder')} />
                                    <Field label={mode === 'air' ? t('field.flight') : t('field.vessel')} name="vessel_name" value={shipment.vessel_name} onChange={set('vessel_name')} />
                                    <PortOfEntryField label={t('field.poe')} mode={mode} value={shipment.port_of_entry}
                                        onChange={(v) => setShipment((s) => ({ ...s, port_of_entry: v }))} />
                                    <Field label={t('field.eta')} name="eta" type="datetime-local" value={eta} onChange={(e) => setEta(e.target.value)} />
                                    {!marine && (
                                        <Field label={t('field.destination')} name="destination" value={destination} onChange={(e) => setDestination(e.target.value)} placeholder={t('field.destinationPlaceholder')} />
                                    )}
                                    <Field label={t('field.origin')} name="origin_country" as="select" value={shipment.origin_country} onChange={set('origin_country')}
                                        options={[{ value: '', label: t('common.notSure') }, ...COUNTRIES.map(([c]) => ({ value: c, label: `${countryName(c)} (${c})` }))]} />
                                    {IS_ADMIN && (
                                        <Field label={t('field.transactionNumber')} name="transaction_number" value={txn} inputMode="numeric"
                                            onChange={(e) => setTxn(e.target.value)} error={err('transaction_number')} hint={t('field.transactionHintAll')} />
                                    )}
                                    <Field label={t('field.goods')} name="goods_description" as="textarea" rows={2} className="dc-span-2"
                                        value={shipment.goods_description} onChange={set('goods_description')} placeholder={t('field.goodsPlaceholder')} />
                                </div>
                            ) : (
                                <div className="dc-small dc-muted">{t('create.moreDetailsHint')}</div>
                            )}
                        </Card>
                    </div>

                    <div>
                        <Card title={t('create.documents')} sub={t('create.docsSlotsSub')} tight>
                            {[...CORE_DOCS, 'other'].map((slot) => {
                                const mine = files.filter((f) => f.slot === slot);
                                const core = slot !== 'other';
                                const done = mine.length > 0;
                                return (
                                    <div key={slot} className="dc-doc" data-testid={`doc-slot-${slot.replace(/ /g, '-')}`}>
                                        <div className={`dc-doc-icon ${done ? 'dc-tone-green' : 'dc-tone-gray'}`}>
                                            <i className={done ? 'fa-solid fa-check' : core ? CORE_ICONS[slot] : 'fa-regular fa-folder-open'} />
                                        </div>
                                        <div className="dc-doc-main">
                                            <div className="dc-strong">{core ? docName(slot) : t('create.otherDocs')}</div>
                                            <div className="dc-small dc-muted">{core ? t('create.docOptional') : t('create.otherDocsHint')}</div>
                                            {mine.map((f, i) => (
                                                <div key={`${f.file.name}${i}`} className="dc-doc-file" style={{ marginTop: 6, alignItems: 'center', gap: 8, flexWrap: core ? 'nowrap' : 'wrap' }}>
                                                    <i className="fa-regular fa-file-lines dc-muted" />
                                                    <span className="dc-truncate" style={{ color: 'var(--dc-ink)', flex: core ? '1 1 auto' : '1 1 calc(100% - 30px)' }}>{f.file.name}</span>
                                                    {!core && (
                                                        <select className="dc-input" aria-label={t('create.docType')} style={{ width: 'auto', maxWidth: 150, padding: '4px 8px', height: 'auto' }}
                                                            value={f.type} onChange={(e) => setFiles((x) => x.map((y) => (y === f ? { ...y, type: e.target.value } : y)))}>
                                                            {[...CORE_DOCS.map((key) => ({ key })), ...otherTypes].map((d) => <option key={d.key} value={d.key}>{docName(d.key)}</option>)}
                                                        </select>
                                                    )}
                                                    <button type="button" className="dc-link" onClick={() => removeFile(f)}>{t('common.removeLink')}</button>
                                                </div>
                                            ))}
                                        </div>
                                        <div className="dc-doc-side">
                                            <DropZone compact label={done ? t('create.addAnother') : t('create.chooseFile')} onFiles={addFiles(core ? slot : null)} />
                                        </div>
                                    </div>
                                );
                            })}
                        </Card>

                        <Card title={<><i className="fa-regular fa-note-sticky dc-note-icon" /> {IS_ADMIN ? t('create.notesAdmin') : t('create.notes')}</>}
                            sub={IS_ADMIN ? t('create.notesAdminSub') : t('create.notesSub')}>
                            <Field name="note" as="textarea" rows={3} maxLength={2000} value={note} error={errors.note}
                                aria-label={IS_ADMIN ? t('create.notesAdmin') : t('create.notes')}
                                onChange={(e) => setNote(e.target.value)} placeholder={t('create.notesPlaceholder')} />
                        </Card>

                        <Card>
                            {!IS_ADMIN && (
                                <ol className="dc-small" style={{ margin: '0 0 14px', paddingLeft: 18, lineHeight: 1.6 }}>
                                    <li>{t('create.next1')}</li>
                                    <li>{t('create.next2')}</li>
                                    <li>{t('create.next3')}</li>
                                </ol>
                            )}
                            <Button type="submit" block busy={saving} icon="fa-solid fa-paper-plane">{saving ? progress : IS_ADMIN ? t('create.submitAdmin') : t('create.submit')}</Button>
                            <div className="dc-small dc-muted" style={{ marginTop: 10, textAlign: 'center' }}>
                                {IS_ADMIN ? t('create.adminLater') : t('create.editUntil')}
                            </div>
                        </Card>
                    </div>
                </div>
            </form>
        </Page>
    );
}
