import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.js';
import { parseLooseJson, validateAnswers, answerFields, LLM_CACHE_KEY } from '../src/background/llm.js';

const fields = [
  { id: 'f0', label: 'Which office do you prefer?', question: 'which office do you prefer', kind: 'choice', options: ['London', 'Paris'] },
  { id: 'f1', label: 'Tell us about a challenge', question: 'tell us about a challenge', kind: 'long', maxLength: 30 },
  { id: 'f2', label: 'Skills', question: 'skills', kind: 'multi', options: ['Excel', 'Python', 'VBA'] },
];

test('a reply wrapped in prose or fences, or cut short, is still read', () => {
  assert.deepEqual(parseLooseJson('Sure!\n```json\n{"answers":[{"id":"f0","value":"Paris"}]}\n```'), { answers: [{ id: 'f0', value: 'Paris' }] });
  assert.deepEqual(parseLooseJson('{"answers":[{"id":"f0","value":"Paris"},{"id":"f1","value":"I led a te'), { answers: [{ id: 'f0', value: 'Paris' }] });
  assert.equal(parseLooseJson('no json here'), null);
});

test('only answers that fit their field are kept', () => {
  const kept = validateAnswers({ answers: [
    { id: 'f0', value: 'paris', confidence: 0.9 },
    { id: 'f0', value: 'Berlin', confidence: 0.9 },
    { id: 'f1', value: 'I rebuilt the pricing model of my team in two weeks', confidence: 0.8 },
    { id: 'f2', value: ['Python', 'Rust'], confidence: 0.7 },
    { id: 'f9', value: 'x', confidence: 1 },
    { id: 'f0', value: 'London', confidence: 0.2 },
  ] }, fields);
  assert.deepEqual(kept.map((a) => [a.id, a.value]), [['f0', 'Paris'], ['f1', 'I rebuilt the pricing model of'], ['f2', ['Python']]]);
});

function fakeStorage() {
  const data = {};
  return { data, get: async (k) => ({ [k]: data[k] }), set: async (o) => Object.assign(data, o) };
}

test('one grouped call, then the cache: a question already answered is never sent again', async () => {
  const storage = fakeStorage();
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body), headers: init.headers });
    return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"answers":[{"id":"f0","value":"Paris","confidence":0.9},{"id":"f2","value":null,"confidence":0}]}' }] }) };
  };
  const settings = { provider: 'anthropic', keys: { anthropic: 'k' }, models: { anthropic: 'claude-haiku-5-5' } };
  const profile = { identity: { firstName: 'Jean' }, documents: { cv: { data: 'PDF...' } } };
  const first = await answerFields({ settings, profile, fields: [fields[0], fields[2]], job: { company: 'Acme' }, storage });
  assert.deepEqual(first.answers.map((a) => a.value), ['Paris']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.anthropic.com/v1/messages');
  assert.equal(calls[0].headers['anthropic-dangerous-direct-browser-access'], 'true');
  const sent = JSON.parse(calls[0].body.messages[0].content);
  assert.equal(sent.profile.documents, undefined, 'stored files are never sent');
  assert.deepEqual(sent.fields.map((f) => f.id), ['f0', 'f2']);
  const again = await answerFields({ settings, profile, fields: [fields[0], fields[2]], job: { company: 'Acme' }, storage });
  assert.equal(calls.length, 1, 'second fill: zero call');
  assert.equal(again.calls, 0);
  assert.deepEqual(again.answers.map((a) => [a.value, a.cached]), [['Paris', true]]);
  assert.ok(storage.data[LLM_CACHE_KEY]);
});

test('no key: no call; a refused key is reported', async () => {
  let called = false;
  globalThis.fetch = async () => { called = true; return { ok: false, status: 401, json: async () => ({}) }; };
  const none = await answerFields({ settings: { provider: 'mistral', keys: {}, models: {} }, profile: {}, fields, job: {}, storage: fakeStorage() });
  assert.equal(none.error, 'no-key');
  assert.equal(called, false);
  const bad = await answerFields({ settings: { provider: 'mistral', keys: { mistral: 'k' }, models: {} }, profile: {}, fields, job: {}, storage: fakeStorage() });
  assert.equal(bad.error, 'bad-key');
});

test('a fill sends the questions left to the LLM and marks its answers "IA"', async () => {
  loadHtml(`<form><label for="fn">First name</label><input id="fn">
    <label for="o">Which office would you like to join?</label><select id="o"><option value=""></option><option value="l">London</option><option value="p">Paris</option></select>
    <label for="w">Why this role?</label><textarea id="w" required></textarea></form>`);
  let asked = null;
  globalThis.browser = { runtime: { sendMessage: async (m) => {
    if (m.type !== 'LLM_ANSWER') return { ok: true, saved: 0 };
    asked = m;
    return { ok: true, calls: 1, answers: [{ id: 'f0', value: 'Paris', confidence: 0.9 }, { id: 'f1', value: 'Because it matches my M&A internship.', confidence: 0.8 }] };
  } } };
  try {
    const { fillPage, guardDone } = await import('../src/content/index.js');
    const report = await fillPage({ profile: { identity: { firstName: 'Jean' } } });
    await guardDone();
    assert.deepEqual(asked.fields.map((f) => [f.label, f.kind]), [['Which office would you like to join?', 'choice'], ['Why this role?', 'long']]);
    assert.equal(document.getElementById('fn').value, 'Jean');
    assert.equal(document.getElementById('o').value, 'p');
    assert.equal(document.getElementById('w').value, 'Because it matches my M&A internship.');
    assert.equal(report.ai, 2);
    assert.equal(report.filled, 1);
    assert.equal(report.unknown, 0);
  } finally {
    delete globalThis.browser;
  }
});

import { profileFromCv } from '../src/background/llm.js';

test('the CV goes to Anthropic as a PDF document with the empty profile as template', async () => {
  let body = null;
  globalThis.fetch = async (url, init) => { body = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: '{"identity":{"firstName":"Jean"}}' }] }) }; };
  const r = await profileFromCv({ settings: { keys: { anthropic: 'k' }, models: {} }, cv: { data: 'data:application/pdf;base64,JVBERi0x\nMjM=' }, template: { identity: { firstName: '' } } });
  assert.deepEqual(r.profile, { identity: { firstName: 'Jean' } });
  const [doc, text] = body.messages[0].content;
  assert.deepEqual(doc.source, { type: 'base64', media_type: 'application/pdf', data: 'JVBERi0xMjM=' });
  assert.match(text.text, /"firstName":""/);
  assert.equal((await profileFromCv({ settings: { keys: {} }, cv: { data: 'x' }, template: {} })).error, 'no-anthropic-key');
});
