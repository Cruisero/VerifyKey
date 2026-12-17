// Accept both AutoPixel responses and the live event / restore format.
export function queueFields(data) {
    const number = value => Number.isFinite(value) && value >= 0 ? value : -1;
    return {
        queuePosition: number(data.queue_position ?? data.queuePosition),
        queueTotal: number(data.queue_total ?? data.queueTotal),
        etaMinMinutes: number(data.eta_min_minutes ?? data.etaMinMinutes),
        etaMaxMinutes: number(data.eta_max_minutes ?? data.etaMaxMinutes),
        estimatedWait: number(data.estimated_wait_seconds ?? data.estimatedWait),
    };
}

export function queueWait(job, lang) {
    const { etaMinMinutes: min, etaMaxMinutes: max, estimatedWait: seconds } = job;
    const unit = lang === 'en' ? ' min' : ' 分钟';
    if (min >= 0 && max >= min && max > 0) return (min === max ? min : min + '–' + max) + unit;
    if (!(seconds > 0)) return '';
    if (seconds < 60) return Math.ceil(seconds) + (lang === 'en' ? ' sec' : ' 秒');
    return Math.ceil(seconds / 60) + unit;
}

export const isG3m = job => job.source === 'pixel_g3m' || job.tier === 'g3m';


export function isQueuedJob(result) {
    if (result.status !== 'processing') return false;
    if (isG3m(result) && (!result.upstreamStatus || result.upstreamStatus === 'running')) {
        return result.stageLabel === 'PENDING' || result.queuePosition >= 0 ||
            result.etaMaxMinutes > 0 || result.estimatedWait > 0;
    }
    if (result.upstreamStatus) return result.upstreamStatus === 'queued';
    return result.queuePosition >= 0;
}

export function canCancelPixelJob(result) {
    const source = result.source || 'pixel';
    // AutoPixel reports running even during G3M queueing. The server decides whether withdrawal is still possible.
    if (source === 'pixel_g3m' && result.upstreamStatus === 'running') {
        return Boolean(result.jobId) && result.status === 'processing' && (isQueuedJob(result) || !(result.stage > 0));
    }
    return Boolean(result.jobId) && (source === 'pixel' || source.startsWith('pixel_')) && isQueuedJob(result);
}
