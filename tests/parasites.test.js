import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.js';
import { extractFields } from '../src/content/extract.js';

test('inputs of cookie banners, chats, captchas and payment widgets are not application fields', () => {
  loadHtml(`<form>
      <label for="fn">First name</label><input id="fn">
      <label for="em">Email</label><input id="em" type="email">
      <div class="gdpr-consent"><input type="checkbox" id="c" name="consent"><label for="c">I agree to the privacy policy</label></div>
      <div class="iti"><input type="tel" id="ph" aria-label="Phone"><div class="iti__dropdown-content"><input class="iti__search-input" aria-label="Search country"></div></div>
      <label for="cn">Card number</label><input id="cn">
      <input id="cc" autocomplete="cc-exp" aria-label="Expiry">
    </form>
    <div id="onetrust-consent-sdk"><input type="checkbox" id="ot" name="ot-group"><label for="ot">Performance cookies</label><input aria-label="Search vendors"></div>
    <div class="intercom-messenger"><textarea aria-label="Write a reply"></textarea></div>
    <div class="g-recaptcha"><input aria-label="Captcha answer"></div>
    <footer><div id="hubspot-messages-iframe-container"><input type="email" aria-label="Your email"></div></footer>`, { scripts: false });
  const labels = extractFields(document).map((f) => f.label);
  assert.deepEqual(labels, ['First name', 'Email', 'I agree to the privacy policy', 'Phone']);
});
