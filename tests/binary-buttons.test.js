import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.js';
import { extractFields } from '../src/content/extract.js';
import { planFill } from '../src/content/match.js';
import { applyEntry } from '../src/content/fill.js';

const markup = `<div><label for="onsite" class="_required_test">Are you willing to work on-site?</label>
  <div id="binary"><button aria-pressed="false">Yes</button><button aria-pressed="false">No</button><input type="checkbox" name="onsite" style="display:none"></div></div>
  <script>for(const b of document.querySelectorAll('#binary button'))b.addEventListener('click',()=>{for(const x of b.parentElement.querySelectorAll('button'))x.setAttribute('aria-pressed',String(x===b));});</script>`;

test('binary pressed buttons are one required radio choice; a second pass reads the choice', async () => {
  loadHtml(markup);
  const fields=extractFields(document);
  assert.equal(fields.length,1);
  assert.equal(fields[0].kind,'radio');
  assert.equal(fields[0].required,true);
  const profile={answers:{willingToRelocate:true}};
  const [entry]=planFill(fields,profile);
  assert.equal(await applyEntry(entry),true);
  assert.equal(extractFields(document)[0].currentValue,'Yes');
  assert.equal(planFill(extractFields(document),profile)[0].status,'skip');
});

test('binary buttons inside a form must explicitly be type button', async () => {
  loadHtml('<form>'+markup+'</form>');
  assert.equal(extractFields(document).some(f=>f.kind==='radio'),false);
  document.querySelectorAll('#binary button').forEach(b=>b.type='button');
  const [entry]=planFill(extractFields(document),{answers:{willingToRelocate:false}});
  assert.equal(await applyEntry(entry),true);
  assert.equal(extractFields(document)[0].currentValue,'No');
});
