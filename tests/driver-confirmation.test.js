import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadHtml} from './helpers.js';
import {applyEntry} from '../src/content/fill.js';
import {textDriver,sameText} from '../src/content/drivers/text.js';
import {listboxDriver,fillListbox} from '../src/content/drivers/listbox.js';

test('a removed checkbox, radio or select cannot count as a retained value',async()=>{
  for(const kind of ['checkbox','radio','select']){
    const markup=kind==='select'?'<select id="control"><option value="">Select</option><option value="yes">Yes</option></select>':`<input id="control" type="${kind}" value="yes">`;
    loadHtml(markup,{scripts:false});const el=document.getElementById('control');
    el.addEventListener(kind==='select'?'change':'click',()=>el.remove());
    const field={element:el,kind,options:['Yes'],optionEls:kind==='select'?[el.options[1]]:[el]};
    const entry={field,status:'filled',check:true,optionIndex:0};
    assert.equal(await applyEntry(entry),false,kind);assert.equal(entry.unverified,true,kind);
  }
});

test('text confirmation rejects an unexplained prefix and checks a replacement control',async()=>{
  assert.equal(sameText('Al','Alex'),false);assert.equal(sameText('Alex extra','Alex'),false);
  loadHtml('<input id="name" value="Alex">',{scripts:false});const old=document.getElementById('name');
  old.outerHTML='<input id="name" value="Wrong">';
  assert.equal(await textDriver.verify({field:{element:old},value:'Alex'}),false);
  document.getElementById('name').value='Alex';assert.equal(await textDriver.verify({field:{element:old},value:'Alex'}),true);
  document.getElementById('name').remove();assert.equal(await textDriver.verify({field:{element:old},value:'Alex'}),false);
});

test('listbox ignores already-selected pills belonging to other questions and checks the requested choice',async()=>{
  loadHtml(`<div role="listbox"><div role="option" data-automation-id="selectedItem">Careers Site</div></div>
    <button type="button" id="department" aria-haspopup="listbox">Select One</button><div id="menu"></div>
    <script>const b=document.getElementById('department'),menu=document.getElementById('menu');b.onclick=()=>{menu.innerHTML='<div role="listbox"><div role="option">Paris</div><div role="option">Ain</div></div>';for(const o of menu.querySelectorAll('[role=option]'))o.onclick=()=>{b.textContent=o.textContent;menu.innerHTML='';}}</script>`);
  const button=document.getElementById('department'),choice={key:'address.department',candidates:['Paris'],boolean:false};
  assert.equal(await fillListbox(button,choice),true);
  assert.equal(button.textContent,'Paris');
  assert.equal(await listboxDriver.verify({field:{element:button},choice}),true);
  button.textContent='Ain';assert.equal(await listboxDriver.verify({field:{element:button},choice}),false);
});
