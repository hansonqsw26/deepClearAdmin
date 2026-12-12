/**
 * Orange "DEV" badge on every page of the dev site, so test work is never confused
 * with the live site. Renders nothing on production.
 */
import { useEffect } from 'react';
import { ENVIRONMENT, IS_DEV_ENVIRONMENT } from '../config/env';

const style = {
    position: 'fixed',
    left: 12,
    bottom: 12,
    zIndex: 99999,
    padding: '4px 10px',
    borderRadius: 6,
    background: '#ea580c',
    color: '#fff',
    font: '600 12px/1.4 system-ui, sans-serif',
    letterSpacing: '0.04em',
    boxShadow: '0 2px 6px rgba(0,0,0,0.25)',
    pointerEvents: 'none',
};

export default function EnvironmentBadge() {
    useEffect(() => {
        if (IS_DEV_ENVIRONMENT && !document.title.startsWith('[DEV]')) document.title = `[DEV] ${document.title}`;
    }, []);
    if (!IS_DEV_ENVIRONMENT) return null;
    return (
        <div style={style} role="status" aria-label="Dev environment, test data only">
            {ENVIRONMENT.toUpperCase()} · test data
        </div>
    );
}
