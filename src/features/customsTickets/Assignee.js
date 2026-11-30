/**
 * Who handles a customs file inside DeepClear (staff only, never shown to clients).
 * Everyone on staff sees the assignee; only full-access staff can change it
 * (the API checks this too).
 */
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { customsApi, IS_ADMIN } from './customs.api';
import { canManageAccounts } from './Importers';
import { useToast } from '../../ui/components';

export const canAssign = () => IS_ADMIN && canManageAccounts();

let cached = null;
/** Active staff [{ admin_id, name }] and my own id, loaded once per page load. */
export function useAssignees() {
    const [state, setState] = useState(cached || { data: [], me: null });
    useEffect(() => {
        if (!IS_ADMIN || cached) return undefined;
        let alive = true;
        customsApi.assignees().then((r) => {
            cached = { data: r.data || [], me: r.me };
            if (alive) setState(cached);
        }).catch(() => {});
        return () => { alive = false; };
    }, []);
    return state;
}

/**
 * Picker (full-access staff) or plain name (everyone else).
 * onChange({ assigned_to, assignee_name }) after a successful save.
 */
export function AssigneePicker({ mainId, assignedTo, assigneeName, onChange, compact }) {
    const { t } = useTranslation();
    const toast = useToast();
    const { data: staff, me } = useAssignees();
    const [busy, setBusy] = useState(false);
    const value = assignedTo ? String(assignedTo) : '';

    if (!IS_ADMIN) return null;
    if (!canAssign()) {
        return assigneeName
            ? <span><i className="fa-regular fa-user dc-muted" style={{ marginRight: 6 }} />{assigneeName}</span>
            : <span className="dc-muted">{t('assign.nobody')}</span>;
    }

    const save = async (next) => {
        setBusy(true);
        try {
            const r = await customsApi.assign(mainId, next ? Number(next) : null);
            if (onChange) onChange({ assigned_to: r.assigned_to, assignee_name: r.assignee_name });
            toast.success(r.assignee_name ? t('assign.saved', { name: r.assignee_name }) : t('assign.cleared'));
        } catch (e) {
            toast.error(e.message);
        } finally {
            setBusy(false);
        }
    };

    // Keep the current assignee selectable even if their account was turned off since.
    const options = staff.some((s) => String(s.admin_id) === value) || !value
        ? staff
        : [...staff, { admin_id: assignedTo, name: assigneeName || `#${assignedTo}` }];

    return (
        <span className="dc-assign" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} role="presentation">
            <select
                className={`dc-input ${compact ? 'dc-input-sm' : ''}`}
                value={value}
                disabled={busy}
                aria-label={t('assign.label')}
                onChange={(e) => save(e.target.value)}
            >
                <option value="">{t('assign.nobody')}</option>
                {options.map((s) => (
                    <option key={s.admin_id} value={String(s.admin_id)}>
                        {s.name}{String(s.admin_id) === String(me) ? ` (${t('assign.you')})` : ''}
                    </option>
                ))}
            </select>
        </span>
    );
}
