/** Small customs-specific pieces: stage/CBSA badges and the progress stepper. */
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, Field } from '../../ui/components';
import { cbsaName, stageDesc, stageName } from '../../i18n';
import { PORTS, STAGE_TONE, STAGE_ICON, cbsaTone, portsFor } from './customsMeta';
import { IS_ADMIN } from './customs.api';

/** `label` is the API's English name, used only when the stage key is unknown. */
export function StageBadge({ stage, label }) {
    useTranslation();
    return <Badge tone={STAGE_TONE[stage] || 'gray'}>{stageName(stage, label)}</Badge>;
}

export function CbsaBadge({ code, label }) {
    const { t } = useTranslation();
    if (code === null || code === undefined || Number(code) === 0) return <Badge tone="gray" plain>{t('cbsa.notReported')}</Badge>;
    return <Badge tone={cbsaTone(code)} title={t('cbsa.codeTitle', { code })}>{cbsaName(code, label)}</Badge>;
}

/** The last stage on the main path the file was moved to (from the timeline), or null. */
export function lastMainStage(mainPath, timeline) {
    const reached = (timeline || [])
        .filter((e) => e.event_type === 'stage' && mainPath.includes(e.stage))
        .sort((a, b) => b.event_id - a.event_id)[0];
    return reached ? reached.stage : null;
}

const SIDE_ANCHOR = { awaiting_client: 'in_review', cbsa_exam: 'release_requested' };

/**
 * Where a side stage (action needed, CBSA exam) sits on the main path: the step it
 * usually detours from, or, when the file had already gone further (e.g. "Action
 * needed" to confirm the CAD after release), the step after the last one reached.
 * Uses the stage changes in the timeline; returns -1 for a stage off the path.
 */
export function stepIndex(stage, mainPath, timeline) {
    const usual = SIDE_ANCHOR[stage];
    if (!usual) return mainPath.indexOf(stage);
    const usualIdx = mainPath.indexOf(usual);
    const lastIdx = mainPath.indexOf(lastMainStage(mainPath, timeline));
    return lastIdx > usualIdx ? Math.min(lastIdx + 1, mainPath.length - 1) : usualIdx;
}

/**
 * Progress along the normal path. Side stages (action needed, CBSA exam) show
 * as a warning on the step they hold up; cancelled shows on its own.
 */
export function StageStepper({ stage, stages, mainPath, timeline, children }) {
    const { t } = useTranslation();
    if (!stages) return null;
    const byKey = Object.fromEntries(stages.map((s) => [s.key, s]));
    const currentIndex = stepIndex(stage, mainPath, timeline);
    const side = stage === 'awaiting_client' || stage === 'cbsa_exam';
    const current = byKey[stage] || {};
    const label = (key) => stageName(key, (byKey[key] || {}).label);

    return (
        <div>
            <div className="dc-stepper" aria-label={t('progress')}>
                {mainPath.map((key, i) => {
                    const done = currentIndex > i || (stage === 'completed' && key === 'completed');
                    const isCurrent = i === currentIndex && stage !== 'completed';
                    return (
                        <div key={key} className={`dc-step ${done ? 'done' : ''} ${isCurrent ? 'current' : ''} ${isCurrent && side ? 'warn' : ''}`}>
                            <div className="dc-step-dot">{done ? <i className="fa-solid fa-check" /> : i + 1}</div>
                            <div className="dc-step-label">{isCurrent && side ? label(stage) : label(key)}</div>
                        </div>
                    );
                })}
            </div>
            <div className={`dc-callout dc-tone-${STAGE_TONE[stage] || 'gray'}`}>
                <i className={STAGE_ICON[stage] || 'fa-solid fa-circle-info'} />
                <div>
                    <b>{label(stage)}</b>
                    {(IS_ADMIN && t(`stageAdmin.${stage}`, { defaultValue: '' })) || stageDesc(stage, current.description)}
                    {children}
                </div>
            </div>
        </div>
    );
}

/**
 * Port of entry: a list of common ports for the transport mode, plus "Other" for anything else.
 * onChange gets the new text value. A saved value that is not in the list shows as typed text under "Other".
 */
export function PortOfEntryField({ mode, value, onChange, label, name = 'port_of_entry', error, className = '' }) {
    const { t } = useTranslation();
    const ids = portsFor(mode);
    const listed = ids.some((id) => PORTS[id] === value);
    const [other, setOther] = useState(!!value && !listed);
    const showOther = other || (!!value && !listed);
    const pick = (e) => {
        const v = e.target.value;
        if (v === '__other') { setOther(true); onChange(listed ? '' : value); return; }
        setOther(false);
        onChange(v);
    };
    return (
        <Field label={label} name={name} error={error} className={className}>
            <select id={name} className="dc-input" value={showOther ? '__other' : (listed ? value : '')} onChange={pick}>
                <option value="">{t('common.notSure')}</option>
                {ids.map((id) => <option key={id} value={PORTS[id]}>{t(`port.${id}`, { defaultValue: PORTS[id] })}</option>)}
                <option value="__other">{t('port.other')}</option>
            </select>
            {showOther && (
                <input className="dc-input" style={{ marginTop: 8 }} name={`${name}_other`} aria-label={t('port.otherLabel')}
                    value={value || ''} placeholder={t('port.otherPlaceholder')} onChange={(e) => onChange(e.target.value)} autoFocus={!value} />
            )}
        </Field>
    );
}
