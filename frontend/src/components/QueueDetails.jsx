import { isG3m, queueWait } from '../utils/jobStatus';
import './QueueDetails.css';

export default function QueueDetails({ job, lang = 'zh' }) {
    const en = lang === 'en';
    const wait = queueWait(job, lang);
    const position = job.queuePosition;
    const rank = isG3m(job) ? position : position + 1;
    const total = job.queueTotal > 0 ? job.queueTotal.toLocaleString(en ? 'en-US' : 'zh-CN') : '';
    return (
        <div className="queue-details" role="status">
            <span className="queue-rank">
                {en ? 'Queued' : '排队中'}
                {position >= 0 && <strong>{rank === 0 ? (en ? 'Next' : '即将开始') : en ? `#${rank}` : `第 ${rank} 位`}</strong>}
            </span>
            {total && <span>{en ? `${total} in queue` : `共 ${total} 个任务`}</span>}
            {wait && <span className="queue-wait">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" />
                </svg>
                {en ? 'Est. wait' : '预计等待'} <strong>{wait}</strong>
            </span>}
        </div>
    );
}
