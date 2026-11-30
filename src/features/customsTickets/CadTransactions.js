/**
 * Staff only: the transaction numbers read from a CAD PDF.
 *
 * When staff upload a draft or signed CAD, the API reads the PDF's text (no AI),
 * finds every transaction number in it, saves the ones that clearly belong to
 * containers without a number and checks them with Candata. This panel shows
 * how many were found, their CBSA status, and lets the broker save the rest.
 * Scanned PDFs have no text: the panel says so and opens the manual entry.
 */
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Button, Card, useToast } from '../../ui/components';
import { call, customsApi } from './customs.api';
import { CbsaBadge } from './CustomsBits';

export const CAD_DOC_TYPES = ['draft cad', 'release cad'];
export const canReadCad = (docKey, file) => CAD_DOC_TYPES.includes(docKey) && /\.pdf$/i.test(file.file_name || file.file_link || '');

export const cadApi = {
    read: (mainId, fileId) => call('/readCadTransactions', { main_id: mainId, file_id: fileId }),
};

function NumberRow({ n, ticket, containers, onSaved }) {
    const { t } = useTranslation();
    const toast = useToast();
    const [ids, setIds] = useState(() => new Set(n.suggested_container_ids || []));
    const [saving, setSaving] = useState(false);
    const saved = n.on_containers.length > 0;

    useEffect(() => { setIds(new Set(n.suggested_container_ids || [])); }, [n]);

    const toggle = (id) => setIds((s) => {
        const next = new Set(s);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
    });
    const save = async () => {
        setSaving(true);
        try {
            await customsApi.setEntry(ticket.main_id, n.number, [...ids]);
            toast.success(t('details.entrySaved'));
            onSaved(n.number);
        } catch (e) {
            toast.error(e.message);
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="dc-cad-txn" data-testid={`cad-txn-${n.number}`} style={{ padding: '10px 0', borderTop: '1px solid var(--dc-line)' }}>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <span className="dc-mono dc-strong" style={{ fontSize: 15 }}>{n.formatted}</span>
                {n.source === 'pattern' && <Badge tone="amber" plain>{t('cadTxn.checkNumber')}</Badge>}
                {n.status ? <CbsaBadge code={n.status.code} label={n.status.label} /> : <span className="dc-small dc-muted">{t('cadTxn.noStatus')}</span>}
            </div>
            {saved ? (
                <div className="dc-small dc-muted" style={{ marginTop: 4 }}>
                    <i className="fa-solid fa-check" style={{ color: 'var(--dc-green)', marginRight: 6 }} />
                    {t('cadTxn.savedOn', { containers: n.on_containers.filter(Boolean).join(', ') || t('details.thisUnit') })}
                </div>
            ) : (
                <div style={{ marginTop: 6 }}>
                    <div className="dc-small dc-muted" style={{ marginBottom: 4 }}>
                        {n.found_containers.length ? t('cadTxn.printedWith', { containers: n.found_containers.join(', ') }) : t('cadTxn.pickContainers')}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 18px', alignItems: 'center' }}>
                        {containers.map((c) => (
                            <label key={c.container_id} className="dc-small" style={{ display: 'flex', gap: 6, alignItems: 'center', margin: 0 }}>
                                <input type="checkbox" checked={ids.has(c.container_id)} onChange={() => toggle(c.container_id)} />
                                <span className="dc-mono">{c.container_number || t('details.thisUnit')}</span>
                                {c.transaction_number && <span className="dc-muted dc-mono">({c.transaction_number})</span>}
                            </label>
                        ))}
                        <Button size="sm" busy={saving} disabled={ids.size === 0} icon="fa-solid fa-check" onClick={save}>
                            {t('details.entrySave', { count: ids.size })}
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
}

/** scan: the API's cad_scan / readCadTransactions answer. */
export function CadScanPanel({ scan, ticket, containers, busy, onClose, onEnterManually, onSaved }) {
    const { t } = useTranslation();
    const count = scan.numbers.length;
    const left = scan.numbers.filter((n) => !n.on_containers.length).length;

    return (
        <Card id="dc-cad-scan" title={t('cadTxn.title')} sub={scan.file_name}
            actions={<Button variant="ghost" size="sm" icon="fa-solid fa-xmark" onClick={onClose} aria-label={t('cadTxn.close')} />}>
            {busy && <div className="dc-small dc-muted"><span className="dc-spinner" style={{ width: 12, height: 12, borderWidth: 2 }} /> {t('cadTxn.reading')}</div>}
            {!scan.readable ? (
                <div className="dc-alert dc-tone-amber" data-testid="cad-scan-unreadable">
                    <i className="fa-solid fa-triangle-exclamation" style={{ marginRight: 8 }} />
                    {t(`cadTxn.reason.${scan.reason}`, { defaultValue: t('cadTxn.reason.unreadable') })}
                    <div style={{ marginTop: 8 }}>
                        <Button size="sm" variant="secondary" icon="fa-solid fa-file-signature" onClick={onEnterManually}>{t('cadTxn.enterManually')}</Button>
                    </div>
                </div>
            ) : count === 0 ? (
                <div className="dc-alert dc-tone-amber" data-testid="cad-scan-none">
                    <i className="fa-solid fa-magnifying-glass" style={{ marginRight: 8 }} />
                    {t('cadTxn.noneFound')}
                    <div style={{ marginTop: 8 }}>
                        <Button size="sm" variant="secondary" icon="fa-solid fa-file-signature" onClick={onEnterManually}>{t('cadTxn.enterManually')}</Button>
                    </div>
                </div>
            ) : (
                <>
                    <div className="dc-strong" style={{ marginBottom: 6 }} data-testid="cad-scan-count">
                        {t('cadTxn.found', { count })}
                    </div>
                    {scan.saved.length > 0 && (
                        <div className="dc-alert dc-tone-green" style={{ marginBottom: 10 }}>
                            <i className="fa-solid fa-check" style={{ marginRight: 8 }} />
                            {t('cadTxn.autoSaved', { count: scan.saved.length })}
                        </div>
                    )}
                    {left > 0 && <p className="dc-small dc-muted" style={{ marginTop: 0 }}>{t('cadTxn.leftHelp', { count: left })}</p>}
                    {scan.numbers.map((n) => (
                        <NumberRow key={n.number} n={n} ticket={ticket} containers={containers} onSaved={onSaved} />
                    ))}
                    <p className="dc-small dc-muted" style={{ marginBottom: 0, marginTop: 10 }}>{t('cadTxn.footer')}</p>
                </>
            )}
        </Card>
    );
}
