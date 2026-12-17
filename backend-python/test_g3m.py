"""Run Pixel submission against in-memory history and a simulated AutoPixel API."""
import ast
from datetime import datetime
import logging
from pathlib import Path
import re
import sqlite3
import sys
import time
from typing import Optional
import unittest
from unittest.mock import AsyncMock, Mock, patch
import uuid

from fastapi import Header, HTTPException
import httpx
from pydantic import BaseModel

import database
import g3m
import verification_history as history


def load_submission(ns):
    source = Path(__file__).with_name('main.py')
    names = {'pixel_get_job', '_build_user_active_verifications', '_is_terminal_history_status', 'PixelJobRequest', 'pixel_submit_job', '_normalize_pixel_2fa', '_is_three_month_mode',
             '_get_pixel_failure_message', '_upsert_user_verification_result', '_get_user_verification_row',
             '_user_cdk_tag', '_finalize_user_failure', '_deduct_user_credits_or_raise', '_refund_user_credits'}
    nodes = []
    for node in ast.parse(source.read_text()).body:
        if getattr(node, 'name', '') in names:
            node.decorator_list = []
            nodes.append(node)
        elif isinstance(node, ast.Assign) and getattr(node.targets[0], 'id', '') == 'THREE_MONTH_MODE_ALIASES':
            nodes.append(node)
    exec(compile(ast.Module(body=nodes, type_ignores=[]), str(source), 'exec'), ns)


class G3MTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        db.row_factory = sqlite3.Row
        db.execute("""CREATE TABLE verification_history(id, status, verification_id, message, cdk,
                   timestamp, via, email, cost, sheerid_verification_id, is_refunded DEFAULT 0)""")
        self.db = db
        self.auth = Mock()
        self.auth.verify_token.return_value = dict(id=7, credits=10)
        self.flags = {}
        cfg = Mock()
        cfg.get_config.return_value = {'serviceMaintenance': self.flags}
        for patcher in (patch.dict(sys.modules, auth=self.auth, config_manager=cfg),
                        patch.object(database, 'get_connection', return_value=db)):
            patcher.start()
            self.addCleanup(patcher.stop)
        client = AsyncMock()
        self.get = client.__aenter__.return_value.get
        self.post = client.__aenter__.return_value.post
        self.post.return_value = httpx.Response(200, json=dict(job_id='new', status='running'))
        self.ns = dict(globals(), auth=self.auth, normalize_gmail_email=str.lower,
                       _pixel_job_context={}, _register_async_task=Mock(), broadcast_verify_event=Mock(),
                       _build_verify_event_meta=Mock(return_value={}),
                       _get_pixel_config=lambda: dict(enabled=True, apiKey='fake', baseUrl='https://test.invalid'))
        patcher = patch.object(httpx, 'AsyncClient', return_value=client)
        patcher.start()
        self.addCleanup(patcher.stop)
        load_submission(self.ns)

    async def submit(self, secret='12345678 87654321'):
        req = self.ns['PixelJobRequest'](mode='gemini-3m', email='test@example.org', password='fake', twofa=secret)
        return await self.ns['pixel_submit_job'](req, 'Bearer fake')

    async def test_independent_channel_and_duplicate(self):
        self.flags['gemini_three_month'] = True
        self.db.execute("INSERT INTO verification_history(email,via,status) VALUES ('test@example.org','pixel_three_month','pass')")
        self.assertEqual((await self.submit())['mode'], 'g3m')
        payload = self.post.call_args.kwargs['json']
        self.assertEqual((payload['mode'], payload['totp_secret']), ('g3m', '12345678,87654321'))
        self.assertEqual((await self.submit())['job_id'], 'new')
        self.post.assert_awaited_once()
        self.assertFalse(history.get_processing_history_by_email('test@example.org'))
        self.assertEqual(self.ns['_pixel_job_context']['new']['cost'], 3.5)
        history.transition_task_status('new', 'pass')
        self.assertEqual((await self.submit())['job_id'], 'new')
        self.auth.deduct_credits.assert_called_once()
        self.auth.update_credits.assert_not_called()

    async def test_invalid_or_hidden_before_billing(self):
        for secret in ['', '123456', '22222222 22222222', '12345678,87654321,12345678', 'short']:
            with self.assertRaises(HTTPException) as exc:
                await self.submit(secret)
            self.assertEqual(exc.exception.status_code, 400)
        self.flags['gemini_g3m'] = 'hidden'
        with self.assertRaises(HTTPException) as exc:
            await self.submit()
        self.assertEqual(exc.exception.status_code, 503)
        self.auth.deduct_credits.assert_not_called()

    async def test_immediate_failure_refunded_once(self):
        self.post.return_value = httpx.Response(200, json=dict(status='failed', error='G3M_UNAVAILABLE'))
        result = await self.submit('jbsw y3dp ehpk 3pxp')
        self.assertEqual(result['status'], 'failed')
        self.assertEqual(self.post.call_args.kwargs['json']['totp_secret'], 'JBSWY3DPEHPK3PXP')
        row = self.db.execute('SELECT * FROM verification_history').fetchone()
        history.transition_task_status(row['verification_id'], 'failed')
        self.auth.update_credits.assert_called_once()
        self.assertEqual(self.auth.update_credits.call_args.args, (7, 3.5))

    async def test_queue_poll_event_and_refresh(self):
        data = dict(mode='g3m', status='running', job_id='new', stage=2, stage_label='PENDING',
                    queue_position=412, queue_total=2950, eta_min_minutes=22, eta_max_minutes=31,
                    estimated_wait_seconds=1590)
        self.post.return_value = httpx.Response(200, json=data)
        self.assertEqual((await self.submit())['queue_total'], 2950)
        self.ns['_build_verify_event_meta'].return_value = {'source': 'pixel_g3m'}
        self.get.return_value = httpx.Response(200, json=data)
        self.assertEqual(await self.ns['pixel_get_job']('new'), data)
        event = self.ns['broadcast_verify_event'].call_args.args[0]
        self.assertEqual(event['queuePosition'], 412)
        self.assertEqual(event['estimatedWait'], 1590)
        self.ns['_load_pending_async_tasks'] = lambda: {
            'new': dict(type='pixel', task_id='new', payload=dict(mode='g3m', user_id=7))}
        restored, = self.ns['_build_user_active_verifications'](7)
        self.assertEqual(restored['source'], 'pixel_g3m')
        self.assertEqual((restored['etaMinMinutes'], restored['etaMaxMinutes']), (22, 31))
        self.assertFalse(self.ns['_build_user_active_verifications'](8))
        data.update(queue_position=-1, queue_total=None, eta_min_minutes=None, eta_max_minutes=None,
                    estimated_wait_seconds=0, stage_label='EXECUTING')
        self.get.return_value = httpx.Response(200, json=data)
        await self.ns['pixel_get_job']('new')
        restored, = self.ns['_build_user_active_verifications'](7)
        self.assertIsNone(restored['queueTotal'])
        self.assertEqual(restored['queuePosition'], -1)

    async def test_unconfirmed(self):
        self.post.return_value = httpx.Response(409, json=dict(code='g3m_result_unconfirmed', job_id='old'))
        with self.assertRaises(HTTPException) as exc:
            await self.submit()
        self.assertEqual((exc.exception.status_code, exc.exception.detail['job_id']), (409, 'old'))
        self.auth.update_credits.assert_called_once()
