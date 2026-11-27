import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.js';
import { extractFields } from '../src/content/extract.js';
import { planFill } from '../src/content/match.js';
import { applyEntry } from '../src/content/fill.js';

test('a hierarchical source prompt reaches the company website leaf, never an event or referral', async () => {
  loadHtml(`<h2>My Information</h2><label for="source">How Did You Hear About Us?</label>
    <div data-automation-id="multiSelectContainer"><input id="source" data-uxi-widget-type="selectinput" aria-controls="list"></div><div id="list" role="listbox"></div>
    <script>
      const box=document.getElementById('source'), list=document.getElementById('list');
      function show(names,category=false){ list.innerHTML=names.map(t=>'<div role="option"><div data-automation-id="promptLeafNode">'+t+'</div></div>').join('');
        for(const item of list.children)item.firstElementChild.addEventListener('click',()=>{
          if(category)return show(['Example Careers Website','Employee Referral']);
          const pill=document.createElement('span');pill.dataset.automationId='selectedItem';pill.textContent=item.textContent;box.parentElement.append(pill);list.innerHTML='';
        });
      }
      box.addEventListener('click',()=>show(['Career Websites','Job Fairs'],true));
    </script>`);
  const [entry]=planFill(extractFields(document),{answers:{howDidYouHear:'Company website'}});
  assert.equal(await applyEntry(entry),'Example Careers Website');
  assert.equal(document.querySelector('[data-automation-id=selectedItem]').textContent,'Example Careers Website');
});

test('civilities translate only from an explicit title in the profile', () => {
  const field={fieldId:'prefix',label:'Prefix',kind:'select',options:['Madame','Monsieur'],currentValue:null};
  const [entry]=planFill([field],{identity:{title:'Mr'}});
  assert.equal(entry.field.options[entry.optionIndex],'Monsieur');
  assert.equal(planFill([field],{identity:{gender:'Male'}})[0].status,'unknown');
});
