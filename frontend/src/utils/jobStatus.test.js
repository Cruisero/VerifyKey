import test from 'node:test';
import assert from 'node:assert/strict';
import { isQueuedJob, canCancelPixelJob, queueFields, queueWait } from './jobStatus.js';

const task = { status: 'processing', jobId: 'job1', source: 'pixel_sheerid' };

test('queued SheerID tasks can be cancelled without position or Chinese messages', () => {
    for (const queuePosition of [undefined, -1, 0, 5]) {
        assert.equal(canCancelPixelJob({ ...task, upstreamStatus: 'queued', queuePosition, message: 'Waiting' }), true);
    }
});

test('running and terminal state overrides stale queue data', () => {
    for (const upstreamStatus of ['running', 'success', 'failed', 'cancelled']) {
        assert.equal(canCancelPixelJob({ ...task, upstreamStatus, queuePosition: 5, message: '排队中' }), false);
    }
    assert.equal(canCancelPixelJob({ ...task, status: 'failed', upstreamStatus: 'queued' }), false);
});

test('unknown state is not guessed from translated messages', () => {
    assert.equal(isQueuedJob({ ...task, queuePosition: -1, message: '排队中' }), false);
    assert.equal(isQueuedJob({ ...task, queuePosition: 0 }), true);
});

test('other providers cannot use the Pixel cancellation endpoint', () => {
    for (const source of ['kpixel', 'vpixel', 'ypixel', 'gpt']) {
        assert.equal(canCancelPixelJob({ ...task, upstreamStatus: 'queued', source }), false);
    }
    assert.equal(canCancelPixelJob({ ...task, upstreamStatus: 'queued', jobId: '' }), false);
});

test('G3M accepts cancellation requests before execution even while reporting running', () => {
    const job = { ...task, source: 'pixel_g3m', upstreamStatus: 'running', queuePosition: -1 };
    assert.equal(canCancelPixelJob(job), true);
    assert.equal(canCancelPixelJob({ ...job, stage: 1 }), false);
    assert.equal(canCancelPixelJob({ ...job, status: 'failed' }), false);
    assert.equal(canCancelPixelJob({ ...job, upstreamStatus: 'queued' }), true);
});

test('G3M running PENDING uses the upstream rank and ETA range, including after restore', () => {
    const fields = queueFields({queue_position: 412, queue_total: 2950, eta_min_minutes: 22,
        eta_max_minutes: 31, estimated_wait_seconds: 1590});
    const job = {...task, ...fields, source: 'pixel_g3m', upstreamStatus: 'running', stage: 2, stageLabel: 'PENDING'};
    assert.deepEqual(queueFields(job), fields);
    assert.equal(isQueuedJob(job), true);
    assert.equal(canCancelPixelJob(job), true);
    assert.equal(queueWait(job, 'zh'), '22–31 分钟');
    assert.equal(isQueuedJob({...job, status: 'success'}), false);
    assert.equal(isQueuedJob({...job, ...queueFields({}), stageLabel: 'EXECUTING'}), false);
});

test('missing queue data is distinct from zero and wait seconds are a fallback', () => {
    const fields = queueFields({queue_position: null, eta_min_minutes: null, eta_max_minutes: null});
    assert.equal(fields.queuePosition, -1);
    assert.equal(queueFields({queue_position: 0}).queuePosition, 0);
    assert.equal(queueWait(fields, 'zh'), '');
    assert.equal(queueWait({...fields, estimatedWait: 120}, 'zh'), '2 分钟');
    assert.equal(queueWait({...fields, estimatedWait: 45}, 'en'), '45 sec');
});
