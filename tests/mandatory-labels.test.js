import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadHtml} from './helpers.js';
import {extractFields} from '../src/content/extract.js';

test('a mandatory label image or explicit label title counts without input.required',()=>{
  loadHtml(`<label for="a" title="The field Email Address is mandatory.">Email Address<span>Required</span></label><input id="a">
    <label for="b"><img class="iam-entity-label-mandatory" alt="">User Name</label><input id="b">
    <label for="c">Optional note</label><input id="c">`,{scripts:false});
  assert.deepEqual(extractFields(document).map(f=>f.required),[true,true,false]);
});

test('a mandatory image inside a questionnaire legend makes the whole radio group required',()=>{
  loadHtml('<fieldset><legend><label for="q" title="This field is mandatory"><img class="requiredimg">1. Are you at least 18?</label></legend><label><input name="q" type="radio" value="y">Yes</label><label><input name="q" type="radio" value="n">No</label></fieldset>',{scripts:false});
  const [f]=extractFields(document);assert.equal(f.kind,'radio');assert.equal(f.required,true);
});
