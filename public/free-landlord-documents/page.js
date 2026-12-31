// /free-landlord-documents: pick a state and each Download goes straight to
// that state's PDF. Without a pick (or without this script) it goes to the
// document's own page, which lists every state. Nothing is sent or kept.
import { SPONSORS } from './sponsors.js';
import { fillSlots } from './lib/slots.js';

const select = document.getElementById('state');
const links = [...document.querySelectorAll('[data-doc]')];

function update() {
  const state = select.value;
  const name = state ? select.options[select.selectedIndex].text : '';
  for (const a of links) {
    const doc = a.dataset.doc;
    const missing = a.dataset.missing.split(' ').includes(state);
    a.toggleAttribute('download', Boolean(state) && !missing);
    if (!state) {
      a.href = a.dataset.page;
      a.textContent = a.dataset.label;
    } else if (missing) {
      a.href = `/landlords/forms/${state}/`;
      a.textContent = `${name}: made in the app`;
    } else {
      a.href = `/free-landlord-documents/files/${doc}/${state}-${doc}.pdf`;
      a.textContent = `Download for ${name}`;
    }
  }
}
if (select) {
  select.addEventListener('change', update);
  update(); // the browser may have kept a pick on Back
}
fillSlots(document, SPONSORS);
