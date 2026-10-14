const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8').replace(/^import .*;\r?\n/gm, '');

function setup() {
    const requests = [], timers = new Map(), listeners = {};
    let chatId = 'one', timerId = 0;
    const settings = { profileId: 'profile', contextTurns: 1, activePresetId: 'preset', presets: [{ id: 'preset', compiledEn: 'Keep $& literal.' }] };
    const context = { chat: [{ is_user: true, mes: 'Past $&' }, { is_user: false, mes: 'Reply' }], extensionSettings: { inputTranslator: settings }, eventTypes: { CHAT_CHANGED: 'changed' }, eventSource: { on: (type, fn) => { listeners[type] = fn; } }, CONNECT_API_MAP: { openai: { selected: 'openai' } } };
    const sandbox = {
        SillyTavern: { getContext: () => context },
        ConnectionManagerRequestService: {
            getSupportedProfiles: () => [{ id: 'profile', api: 'openai' }],
            sendRequest: (...args) => new Promise((resolve, reject) => requests.push({ args, resolve, reject })),
        },
        getCurrentChatId: () => chatId, AbortController, DOMException,
        console: { info() {}, error() {} }, window: { addEventListener() {} },
        document: { readyState: 'loading', addEventListener() {}, querySelector: () => null },
        setInterval() {}, setTimeout: (fn, ms) => { timers.set(++timerId, { fn, ms }); return timerId; }, clearTimeout: id => timers.delete(id),
    };
    vm.createContext(sandbox); vm.runInContext(source + '\ninit();this.runtime=runtime;', sandbox);
    return {
        ...sandbox.window.inputTranslator, context, settings, requests, timers, runtime: sandbox.runtime,
        reply: value => requests.at(-1).resolve({ content: value }),
        changeChat: value => { chatId = value; listeners.changed(); },
        expire: () => { [...timers.values()].find(timer => timer.ms === 60000).fn(); },
    };
}

test('external interface shares settings, context, overrides and post-processing but never touches composer runtime', async () => {
    const s = setup(); assert.equal(s.version, 1);
    s.runtime.lastOriginal = 'manual original'; s.runtime.lastTranslation = 'manual result';
    const pending = s.translate('원문 $&'); const args = s.requests[0].args;
    assert.ok(args[1].includes('<SOURCE>\n원문 $&\n</SOURCE>')); assert.ok(args[1].includes('Keep $& literal.')); assert.ok(args[1].includes('Past $&'));
    assert.equal(args[0], 'profile'); assert.equal(args[3].includePreset, false); assert.equal(args[3].includeInstruct, false); assert.equal(args[4].custom_prompt_post_processing, '');
    s.reply('Hello. "Quoted."'); assert.equal(await pending, 'Hello.\n\n"Quoted."');
    assert.equal(s.runtime.lastOriginal, 'manual original'); assert.equal(s.runtime.lastTranslation, 'manual result'); assert.equal(s.runtime.currentAbortController, null); assert.equal(s.timers.size, 0);
});

for (const response of ['', '  ', null, { text: 'English' }, '한글', '/send bad']) {
    test(`external rejects invalid response ${JSON.stringify(response)}`, async () => {
        const s = setup(); const pending = s.translate('원문'); s.reply(response); await assert.rejects(pending); assert.equal(s.timers.size, 0);
    });
}

test('invalid source and missing profile fail without provider call', async () => {
    const s = setup(); for (const input of ['', null, 123]) await assert.rejects(s.translate(input));
    s.settings.profileId = ''; await assert.rejects(s.translate('원문')); assert.equal(s.requests.length, 0);
});

test('provider failure and timeout reject, abort provider, clean timers, and allow retry', async () => {
    const s = setup(); let pending = s.translate('원문'); s.requests[0].reject(Error('API failed')); await assert.rejects(pending);
    pending = s.translate('원문'); s.expire(); await assert.rejects(pending, /초과/); assert.ok(s.requests[1].args[3].signal.aborted);
    s.requests[1].resolve({ content: 'Late' }); pending = s.translate('원문'); s.reply('Retry.'); assert.equal(await pending, 'Retry.'); assert.equal(s.timers.size, 0);
});

test('abort settles immediately even if provider ignores signal; pre-aborted request never reaches provider', async () => {
    const s = setup(), controller = new AbortController(); const pending = s.translate('원문', { signal: controller.signal }); controller.abort(); await assert.rejects(pending, { name: 'AbortError' });
    assert.equal(s.timers.size, 0); assert.ok(s.requests[0].args[3].signal.aborted); s.reply('Late');
    await assert.rejects(s.translate('원문', { signal: controller.signal }), { name: 'AbortError' }); assert.equal(s.requests.length, 1);
});

test('switching away and back rejects stale result while independent external and manual state remain isolated', async () => {
    const s = setup(); const pending = s.translate('원문'); s.changeChat('two'); s.changeChat('one'); s.reply('Late'); await assert.rejects(pending, /대화/);
    const manual = new AbortController(); s.runtime.currentAbortController = manual;
    const fresh = s.translate('새 원문'); s.reply('Fresh.'); assert.equal(await fresh, 'Fresh.'); assert.equal(s.runtime.currentAbortController, manual);
});
