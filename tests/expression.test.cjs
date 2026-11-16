const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8')
    .replace(/^import .*;\r?\n/gm, '').replace(/^await import\(.*\);\r?\n/gm, '');
const rules = [
    ['dialogue', '- Put spoken dialogue in double quotation marks.'],
    ['thought', '- Put direct internal thoughts in single quotation marks. Keep indirect thoughts, perceptions, and narration as ordinary prose.'],
    ['emphasis', '- Use ALL CAPS for genuine shouting or intense anger, including when repeated exclamation marks in SOURCE clearly signal that intensity.'],
];
function setup(expressionRules) {
    const calls = [];
    const settings = { profileId: 'p', contextTurns: 0, presets: [], expressionRules };
    const context = { extensionSettings: { inputTranslator: settings }, chat: [] };
    const sandbox = {
        SillyTavern: { getContext: () => context },
        ConnectionManagerRequestService: { sendRequest: async (...args) => { calls.push(args); return { content: 'English.' }; } },
        document: { readyState: 'loading', addEventListener() {}, querySelector: () => ({}), documentElement: { style: { setProperty() {} } } },
        window: { addEventListener() {} }, setTimeout() {}, console,
    };
    vm.createContext(sandbox);
    vm.runInContext(read('index.js') + '\nthis.build = buildTranslationPrompt;', sandbox);
    vm.runInContext(`{${read('loader.js')}}`, sandbox);
    return { settings, calls, async prompt(source = '원문') {
        await sandbox.ConnectionManagerRequestService.sendRequest('p', sandbox.build(source), 2048, { includePreset: false }, {});
        return calls.at(-1)[1];
    } };
}
test('all eight selections replace exactly their own final rule and preserve every other byte', async () => {
    const base = await setup().prompt();
    for (let mask = 0; mask < 8; mask++) {
        const entries = Object.fromEntries(rules.map(([key], i) => [key, { mode: mask & (1 << i) ? 'custom' : 'default', rule: `Rule ${key} $& $1 <literal>.` }]));
        let expected = base;
        for (const [key, line] of rules) if (entries[key].mode === 'custom') expected = expected.replace(line, () => entries[key].rule);
        assert.equal(await setup(entries).prompt(), expected);
    }
});
test('missing, empty, whitespace, invalid mode and nonstring rules preserve defaults', async () => {
    const base = await setup().prompt();
    for (const entry of [null, {}, { mode: 'bad', rule: 'bad' }, { mode: 'custom', rule: '' }, { mode: 'custom', rule: ' \n ' }, { mode: 'custom', rule: 123 }]) {
        assert.equal(await setup(Object.fromEntries(rules.map(([key]) => [key, entry]))).prompt(), base);
    }
});
test('rules do not cascade and never replace matching text in source or preset', async () => {
    const source = rules.map(([, line]) => line).join('\n');
    const entries = { dialogue: { mode: 'custom', rule: rules[1][1] }, thought: { mode: 'custom', rule: 'Custom thought.' } };
    const s = setup(entries);
    s.settings.presets = [{ id: 'one', compiledEn: source }]; s.settings.activePresetId = 'one';
    const prompt = await s.prompt(source);
    assert.ok(prompt.includes(`<SETTINGS>\n${source}\n</SETTINGS>`));
    assert.ok(prompt.includes(`<SOURCE>\n${source}\n</SOURCE>`));
    assert.ok(prompt.includes(`${rules[1][1]}\nCustom thought.`));
});
test('JSON save/reload preserves selections; switching to default restores baseline', async () => {
    const entries = Object.fromEntries(rules.map(([key]) => [key, { mode: 'custom', rule: `Custom ${key}.` }]));
    const saved = JSON.parse(JSON.stringify(entries));
    assert.equal(await setup(entries).prompt(), await setup(saved).prompt());
    for (const entry of Object.values(saved)) entry.mode = 'default';
    assert.equal(await setup(saved).prompt(), await setup().prompt());
});
