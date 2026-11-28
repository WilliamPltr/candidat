import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyFrame } from '../src/content/frames.js';

const frame = (src, extra = {}) => classifyFrame({ src, base: 'https://careers.acme.com/jobs/1', topOrigin: 'https://careers.acme.com', visible: true, width: 800, height: 900, ...extra });

test('an embedded ATS or application frame is found; ads, videos, chats and small frames are not', () => {
  assert.equal(frame('https://boards.greenhouse.io/embed/job_app?for=acme&token=1'), 'ats');
  assert.equal(frame('https://acme.icims.com/jobs/1/login'), 'ats');
  assert.equal(frame('https://apply.acme-careers.net/candidature?offre=12'), 'form');
  assert.equal(frame('https://www.youtube.com/embed/abc'), null);
  assert.equal(frame('https://widget.intercom.io/chat'), null);
  assert.equal(frame('https://boards.greenhouse.io/embed/job_app', { width: 100, height: 80 }), null);
  assert.equal(frame('/apply/form'), null, 'same origin: already filled with the page');
  assert.equal(frame('https://player.acme.tv/careers-video'), null);
});
