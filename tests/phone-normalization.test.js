import {test} from 'node:test';
import assert from 'node:assert/strict';
import {samePhone} from '../src/shared/phone.js';
import {planFill} from '../src/content/match.js';
import {extractFields} from '../src/content/extract.js';
import {textDriver} from '../src/content/drivers/text.js';
import {loadHtml} from './helpers.js';

test('calling-code-aware phone comparison accepts formatting without confusing countries',()=>{
 assert.equal(samePhone('+33 6 39 98 00 37','0639980037','+33'),true);
 assert.equal(samePhone('0033 6 39 98 00 37','0639980037','+33'),true);
 assert.equal(samePhone('+44 6 39 98 00 37','0639980037','+33'),false);
 assert.equal(samePhone('+39 06 1234 5678','0612345678','+39'),true);
 assert.equal(samePhone('+33 6 39 98 00 37','0639980037',null),false);
});

test('a reformatted phone is retained and not treated as a different numeric answer',()=>{
 const field={fieldId:'phone',kind:'tel',label:'Phone',currentValue:'+33 6 39 98 00 37',autocomplete:'tel'};
 const profile={identity:{phone:'0639980037',phoneCountryCode:'+33'}};
 assert.equal(planFill([field],profile)[0].status,'skip');
 assert.equal(planFill([{...field,currentValue:'+44 6 39 98 00 37'}],profile)[0].note,'replaced');
 const [unknownCode]=planFill([field],{identity:{phone:'0639980037'}});assert.equal(unknownCode.status,'review');assert.equal(unknownCode.note,'phone-country-code-needed');assert.equal(unknownCode.value,null);
});

test('text-driver verification accepts the registered international mask of a phone field',async()=>{
 loadHtml('<label for="phone">Phone</label><input id="phone" type="tel" value="+33 6 39 98 00 37">',{scripts:false});
 const field=extractFields(document)[0];
 assert.equal(await textDriver.verify({field,profileKey:'identity.phone',value:'0639980037',phoneCountryCode:'+33'}),true);
});
