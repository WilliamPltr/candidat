import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadHtml} from './helpers.js';
import {detectJobRegion} from '../src/content/job-context.js';

test('posting Location heading reads its adjacent paragraph, never the candidate form',()=>{
  loadHtml('<h1>Finance Internship</h1><section><h2>Location</h2><p>Austin, TX</p></section><form><h2>Location</h2><p>London</p><input></form>',{scripts:false});
  assert.equal(detectJobRegion(document),'US');
  loadHtml('<h2>Location</h2><p>Unknown town</p><form><h2>Location</h2><p>London</p></form>',{scripts:false});
  assert.equal(detectJobRegion(document),null);
});

test('a multi-region posting stays ambiguous unless an office is explicitly selected', async()=>{
  const {detectJobRegionContext}=await import('../src/content/job-context.js');
  loadHtml('<h1>Internship - London</h1><div class="job-location">London, England; New York, New York</div>',{scripts:false});
  assert.deepEqual(detectJobRegionContext(document),{region:null,ambiguous:true});
  const fields=[{label:'Preferred office',kind:'select',currentValue:'London'}];
  assert.deepEqual(detectJobRegionContext(document,fields),{region:'UK',ambiguous:false});
  assert.deepEqual(detectJobRegionContext(document,[{label:'What is your desired office?',kind:'checkboxes',currentValue:'London'}]),{region:'UK',ambiguous:false});
  assert.deepEqual(detectJobRegionContext(document,[{label:'Your current location',kind:'combobox',currentValue:'London'}]),{region:null,ambiguous:true});
});
