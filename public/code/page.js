import { onApplePhone, readCode, WORDS } from './code.js';

const $ = (id) => document.getElementById(id);

/** An older phone's way, inside the tap itself. */
function copyOld(text) {
  const box = document.createElement('textarea');
  box.value = text;
  box.setAttribute('readonly', '');
  box.style.cssText = 'position:fixed;top:0;opacity:0;font-size:16px';
  document.body.append(box);
  box.select();
  let done = false;
  try {
    done = document.execCommand('copy');
  } catch {
    /* not here */
  }
  box.remove();
  return done;
}

async function copy(text, tapped) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return tapped && copyOld(text);
  }
}

function show() {
  const found = readCode(location.hash);
  $('digits').hidden = $('copy').hidden = !found;
  $('open').hidden = true;
  $('copy').classList.remove('done');
  $('copy').textContent = 'Copy code';
  $('said').textContent = found ? WORDS.tap : WORDS.none;
  if (!found) return;
  const { code, web } = found;
  $('digits').textContent = code;
  const copied = () => {
    $('copy').textContent = 'Copied';
    $('copy').classList.add('done');
    $('said').textContent = web ? WORDS.copied : WORDS.copiedApp;
    $('open').hidden = web || !onApplePhone(navigator);
  };
  $('copy').onclick = async () => {
    if (await copy(code, true)) copied();
    else $('said').textContent = WORDS.hold;
  };
  // Android's Chrome copies as the page opens; an iPhone waits for the tap.
  copy(code, false).then((done) => done && copied());
}

addEventListener('hashchange', show);
show();
