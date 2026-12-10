// forms/production.js — the kitchen's per-batch production log. Loads after forms/common.js.

let DISHES       = [];   // active dish names, set once the reference lists load
let DISH_ENTRIES = [];   // the same dishes with their System IDs
let KITCHENS     = [];   // active kitchen entries, for the header

// The kitchen's QR code opens this page with ?kitchen=<System ID>, as the dashboard's
// launcher does. There is no kitchen picker: a code for a kitchen the list does not have, or
// no code at all, is refused.
const kitchenParam = new URLSearchParams(window.location.search).get('kitchen') || '';
let kitchenData = null;      // the kitchen's list entry, set once the lists load
let kitchenUnknown = false;  // nothing to file the rows under
const UNKNOWN_KITCHEN_MESSAGE = kitchenParam
  ? 'This code points at a kitchen that is no longer on the list. Ask the office for a new code.'
  : 'Open this form from the kitchen\'s QR code or from the dashboard.';

const cookPicker = createPeoplePicker({
  selectId: 'f-cook',
  customId: 'f-cook-custom',
  addLabel: '+ Add new cook'
});

/** The reason as the sheet records it: the typed text when "Other (specify)" is chosen, else the option. */
function effectiveDiscardReason(data) {
  return data.discardReason === '__other__' ? (data.discardReasonCustom || '').trim() : data.discardReason;
}

/**
 * What is wrong with one dish, or null: a discard has to say why. The produced count is not
 * required here. Save & Next must move on without one, and submit refuses any dish still
 * missing it.
 */
function dishProblem(data) {
  if ((parseInt(data.discarded) || 0) > 0 && !effectiveDiscardReason(data)) {
    return {
      id: data.discardReason === '__other__' ? 'modal-discard-reason-custom' : 'modal-discard-reason',
      message: 'Say why this dish was discarded.'
    };
  }
  return null;
}

// Per-dish entries survive a reload: a production session can run for hours in the kitchen.
const dishEntry = createDishEntry({
  dishes: () => DISHES,
  fields: [
    { key: 'produced',            id: 'modal-produced' },
    { key: 'discarded',           id: 'modal-discarded' },
    { key: 'discardReason',       id: 'modal-discard-reason' },
    { key: 'discardReasonCustom', id: 'modal-discard-reason-custom' }
  ],
  status(data) {
    if (data.produced !== '') return 'complete';
    return (data.discarded !== '' || effectiveDiscardReason(data)) ? 'partial' : 'empty';
  },
  validate: dishProblem,
  totals: [
    { key: 'produced',  id: 'total-produced' },
    { key: 'discarded', id: 'total-discarded' }
  ],
  storageKey: 'tk_production_dish_data',
  onOpen()  { handleDiscardReasonChange(false); },
  onClear() { handleDiscardReasonChange(false); }
});

function handleDiscardReasonChange(focusCustom) {
  const select = document.getElementById('modal-discard-reason');
  const custom = document.getElementById('modal-discard-reason-custom');
  const isOther = select.value === '__other__';
  custom.style.display = isOther ? 'block' : 'none';
  if (!isOther) custom.value = '';
  if (isOther && focusCustom) custom.focus();
}

// ═══════════════════════════════════════════════════════════════════════════
// Page load
// ═══════════════════════════════════════════════════════════════════════════
window.addEventListener('DOMContentLoaded', async () => {
  const lists = await loadReferenceLists(['kitchens', 'cooks', 'dishes']);
  DISH_ENTRIES = activeEntries(lists, 'dishes');
  DISHES       = DISH_ENTRIES.map(dish => dish.name);
  KITCHENS     = activeEntries(lists, 'kitchens');

  kitchenData = KITCHENS.find(k => k.id === kitchenParam) || null;
  if (kitchenData) {
    document.getElementById('kitchen-title').textContent    = kitchenData.name + (kitchenData.location ? ' · ' + kitchenData.location : '');
    document.getElementById('kitchen-location').textContent = 'Production — one log per batch';
    document.title = 'Taipei Kitchen · Production · ' + kitchenData.name;
  } else {
    kitchenUnknown = true;
    document.getElementById('kitchen-title').textContent    = 'Unknown kitchen';
    document.getElementById('kitchen-location').textContent = UNKNOWN_KITCHEN_MESSAGE;
    document.getElementById('submit-btn').disabled = true;
  }
  document.getElementById('kitchen-header').style.display = 'block';

  document.getElementById('f-date').value = localDateISO();
  dishEntry.buildList();
  cookPicker.load(activeEntries(lists, 'cooks'));
});

// ─── Batch cook times ────────────────────────────────────
function timeDiff(t1, t2) {
  const [h1, m1] = t1.split(':').map(Number);
  const [h2, m2] = t2.split(':').map(Number);
  return (h2 * 60 + m2) - (h1 * 60 + m1);
}

/** Minutes as the cell shows them: "45 min" up to an hour, "5h 00m" beyond it. */
function formatCookTime(minutes) {
  if (minutes < 60) return minutes + ' min';
  return Math.floor(minutes / 60) + 'h ' + String(minutes % 60).padStart(2, '0') + 'm';
}

// The cell shows a readable duration; the minute count the sheet stores rides on
// data-minutes, so the display format and the stored value never have to agree.
function calcBatchCook() {
  const start = document.getElementById('b-cook-start').value;
  const end   = document.getElementById('b-cook-end').value;
  const cell  = document.getElementById('b-cook-time');
  if (start && end) {
    let diff = timeDiff(start, end);
    if (diff < 0) diff += 1440;
    cell.dataset.minutes = diff;
    cell.textContent = formatCookTime(diff);
    cell.style.color = diff > 0 ? 'var(--orange)' : 'var(--red)';
  }
}

// ─── Payload ──────────────────────────────────────────────
// One row per dish, keyed to match the Production tab's schema in backend/Schemas.gs.
// One submission id covers the whole batch.
function buildPayload() {
  const submissionId = newSubmissionId();
  const date       = document.getElementById('f-date').value;
  const kitchen    = kitchenData ? kitchenData.name : '';
  const cook       = cookPicker.value();

  // Shared batch values
  const cookTemp   = document.getElementById('b-cook-temp').value;
  const cookStart  = document.getElementById('b-cook-start').value;
  const cookEnd    = document.getElementById('b-cook-end').value;
  const cookTime   = document.getElementById('b-cook-time').dataset.minutes || '';
  const notes      = document.getElementById('f-notes').value;
  const dishSystemIdOf = name => (DISH_ENTRIES.find(d => d.name === name) || {}).id || '';

  const rows = [];
  DISHES.forEach(dish => {
    const data = dishEntry.get(dish);
    rows.push({
      submissionId,
      date, kitchen, cook,
      cookSystemId:    cookPicker.systemId(),
      kitchenSystemId: kitchenData ? kitchenData.id : '',
      kitchenId:       kitchenData ? kitchenData.kitchenId : '',
      dish:          dish,
      dishSystemId:  dishSystemIdOf(dish),
      qtyProduced:   data.produced || '0',
      qtyDiscarded:  data.discarded || '0',
      discardReason: effectiveDiscardReason(data),
      cookTemp:      cookTemp,
      cookStart:     cookStart,
      cookEnd:       cookEnd,
      cookTime:      cookTime,
      notes,
      formType:      'production',
      clientTimestamp: new Date().toISOString()
    });
  });
  return rows;
}

// ─── Validation ───────────────────────────────────────────
// Everything the batch record needs. Specs run in page order so the field scrolled to is
// the topmost one outstanding.
function formIsComplete() {
  if (kitchenUnknown) {
    alert(UNKNOWN_KITCHEN_MESSAGE);
    return false;
  }
  const missing = missingFields([
    { id: 'f-date',                    label: 'Date' },
    { id: cookPicker.activeId(),       label: 'Cook',               value: cookPicker.value() },
    { id: 'b-cook-temp',               label: 'Cook Temp °F' },
    { id: 'b-cook-start',              label: 'Cook Start' },
    { id: 'b-cook-end',                label: 'Cook End' }
  ]);
  if (missing.length) {
    reportMissing('Fill these in before submitting:', missing);
    return false;
  }

  const dishes = dishEntry.invalidDishes();
  if (dishes.length) {
    reportMissing('Every dish needs a produced count, 0 included. Still to enter:', dishes);
    return false;
  }
  return true;
}

// ─── Review ───────────────────────────────────────────────
function showSummary() {
  if (!formIsComplete()) return;

  const rows = buildPayload();
  const cookTemp  = document.getElementById('b-cook-temp').value;
  const cookStart = document.getElementById('b-cook-start').value;
  const cookEnd   = document.getElementById('b-cook-end').value;
  const minutes   = parseInt(document.getElementById('b-cook-time').dataset.minutes, 10);
  document.getElementById('sum-kitchen').textContent    = kitchenData ? kitchenData.name : '—';
  document.getElementById('sum-cook').textContent       = cookPicker.value();
  document.getElementById('sum-cook-times').textContent =
    cookTemp + '°F · ' + cookStart + ' – ' + cookEnd + (isNaN(minutes) ? '' : ' (' + formatCookTime(minutes) + ')');

  // Built with textContent, never innerHTML: dish names are edited on the dashboard and must
  // render as text whatever they contain.
  const dishContainer = document.getElementById('sum-dishes');
  dishContainer.textContent = '';
  rows.forEach(row => {
    const line = document.createElement('div');
    line.style.cssText = 'padding:4px 0;border-bottom:1px solid #f0f0f0;';
    const name = document.createElement('strong');
    name.textContent = row.dish;
    line.appendChild(name);
    const parts = [`${row.qtyProduced} produced`];
    if (row.qtyDiscarded !== '0') parts.push(`−${row.qtyDiscarded} discarded (${row.discardReason})`);
    line.appendChild(document.createTextNode(' · ' + parts.join(' · ')));
    dishContainer.appendChild(line);
  });

  document.getElementById('summary-overlay').classList.add('show');
}

function closeSummary() {
  document.getElementById('summary-overlay').classList.remove('show');
}

function confirmSubmit() {
  closeSummary();
  submitForm();
}

// ─── Submit ───────────────────────────────────────────────
async function submitForm() {
  if (!formIsComplete()) return;

  showStatus('⏳', 'Submitting…', 'Sending to Google Sheets…');
  document.getElementById('submit-btn').disabled = true;

  const payload = buildPayload();

  if (!GOOGLE_SCRIPT_URL) {
    console.log('DEMO MODE — would send:', payload);
    setTimeout(() => {
      showStatus('⚠️', 'Demo Mode', 'config.js is missing or has no webAppUrl. Locally, run: npm run env:staging');
      showStatusDone();
      document.getElementById('submit-btn').disabled = false;
    }, 700);
    return;
  }

  const wrote = await postToBackend({ rows: payload, formType: 'production' });
  if (wrote.ok) {
    showStatus('✅', 'Submitted!', payload.length + ' dish rows saved. You can close this page.');
    showStatusDone();
  } else {
    // The batch is kept locally so nothing is lost, but it does not resend by itself: the
    // kitchen is at a desk and can press submit again, and a silent resend is what put
    // duplicate batches in the sheet.
    localStorage.setItem('tk_prod_backup_' + Date.now(), JSON.stringify(payload));
    showStatus('❌', 'Not Saved',
      `The batch was not recorded and has been kept on this device. Press Submit again when you have a connection. (${wrote.error})`);
    showStatusDone();
    document.getElementById('submit-btn').disabled = false;
  }
}

function clearAll() {
  if (!confirm('Clear all entries on this form?')) return;
  document.querySelectorAll('input:not([type=file]), select, textarea').forEach(el => {
    if (el.type === 'checkbox') el.checked = false;
    else el.value = '';
  });

  dishEntry.reset();
  document.querySelectorAll('.' + INVALID_CLASS).forEach(clearMissing);
  flagCookTemp(document.getElementById('b-cook-temp'));

  // Reset the cook time display and the minutes it carries
  const cookTime = document.getElementById('b-cook-time');
  cookTime.textContent = '—';
  cookTime.style.color = 'var(--orange)';
  delete cookTime.dataset.minutes;
  document.getElementById('f-date').value = localDateISO();
}
