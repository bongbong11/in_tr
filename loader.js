import { ConnectionManagerRequestService } from '../../shared.js';

const originalSendRequest = ConnectionManagerRequestService.sendRequest.bind(ConnectionManagerRequestService);
const translationMarker = 'You are a skilled Korean-to-English literary translator.';
const compileMarker = 'Convert the notes below into concise English translation-reference settings.';
const compilePayloadMarker = 'Return only the finished Markdown settings. No commentary or code fences.\n\n';
const alreadyEnhanced = 'Render Korean idioms, proverbs, culturally specific expressions';
const oldCapsRule = '- Use ALL CAPS only for genuine shouting or screaming.';
const enhancedBlock = `- Render Korean idioms, proverbs, culturally specific expressions, speech habits, implications, and emotional nuance as the closest natural equivalent in the target setting rather than translating them literally.
- Match the same social and emotional effect using language natural to the country, region, era, age, class, profession, and relationship established by SETTINGS and the provided context. Use context-appropriate idiom, slang, profanity, forms of address, titles, terminology, and phrasing while avoiding anachronistic or culturally mismatched wording.
- If no direct equivalent exists, recreate the intended nuance naturally without inventing new facts or changing the underlying meaning.
- Use ALL CAPS for genuine shouting or intense anger, including when repeated exclamation marks in SOURCE clearly signal that intensity.`;

const KOREAN_RE = /[\u3131-\u318E\uAC00-\uD7A3]/;

function compactStoredSettings() {
    const context = SillyTavern.getContext();
    const settings = context.extensionSettings?.inputTranslator;
    if (!settings || !Array.isArray(settings.presets)) return false;

    let changed = false;
    const allowedKeys = ['character', 'dialogue', 'expression', 'narration', 'additional'];

    for (const preset of settings.presets) {
        if ('createdAt' in preset) {
            delete preset.createdAt;
            changed = true;
        }
        if ('updatedAt' in preset) {
            delete preset.updatedAt;
            changed = true;
        }

        const sourceKo = preset.sourceKo && typeof preset.sourceKo === 'object' ? preset.sourceKo : {};
        const compactKo = {};
        for (const key of allowedKeys) {
            const value = String(sourceKo[key] ?? '').trim();
            if (value) compactKo[key] = value;
        }
        if (JSON.stringify(sourceKo) !== JSON.stringify(compactKo)) {
            preset.sourceKo = compactKo;
            changed = true;
        }

        const compiled = String(preset.compiledEn ?? '').trim();
        if (preset.compiledEn !== compiled) {
            preset.compiledEn = compiled;
            changed = true;
        }
    }

    return changed;
}

function saveCompactedSettings() {
    const context = SillyTavern.getContext();
    if (compactStoredSettings()) context.saveSettingsDebounced?.();
}

function getCompileInput(prompt) {
    if (typeof prompt !== 'string' || !prompt.includes(compileMarker)) return '';
    const index = prompt.lastIndexOf(compilePayloadMarker);
    if (index < 0) return '';
    return prompt.slice(index + compilePayloadMarker.length).trim();
}

function getCompatibleOverride(overridePayload) {
    const override = { ...(overridePayload ?? {}) };
    // Do not let legacy translator-side values override the selected profile.
    delete override.reasoning_effort;
    delete override.include_reasoning;
    return override;
}

function syncMobileViewport() {
    const viewport = window.visualViewport;
    const height = Math.round(viewport?.height || window.innerHeight || document.documentElement.clientHeight || 0);
    const offsetTop = Math.round(viewport?.offsetTop || 0);
    document.documentElement.style.setProperty('--itr-viewport-height', `${height}px`);
    document.documentElement.style.setProperty('--itr-viewport-top', `${offsetTop}px`);
}

function injectMobileUiFix() {
    if (document.querySelector('#itr_mobile_visibility_fix')) return;
    const style = document.createElement('style');
    style.id = 'itr_mobile_visibility_fix';
    style.textContent = `
@media (max-width: 600px) {
    .itr-overlay {
        top: var(--itr-viewport-top, 0px) !important;
        bottom: auto !important;
        height: var(--itr-viewport-height, 100dvh) !important;
        min-height: 0 !important;
        align-items: center !important;
        justify-content: center !important;
        box-sizing: border-box !important;
        overflow: hidden !important;
        padding: max(12px, env(safe-area-inset-top)) 10px max(12px, env(safe-area-inset-bottom)) !important;
    }

    .itr-panel {
        width: 100% !important;
        max-width: 560px !important;
        max-height: calc(var(--itr-viewport-height, 100dvh) - 28px - env(safe-area-inset-top) - env(safe-area-inset-bottom)) !important;
        margin: 0 !important;
        border: 1px solid var(--SmartThemeBorderColor) !important;
        border-radius: 14px !important;
    }

    .itr-header,
    .itr-tabs {
        flex: 0 0 auto !important;
    }

    .itr-panel-body {
        min-height: 0 !important;
        overflow-y: auto !important;
        overscroll-behavior: contain !important;
        -webkit-overflow-scrolling: touch !important;
    }
}`;
    document.head.appendChild(style);
}

function prepareSettingsOpen(event) {
    const target = event.target instanceof Element ? event.target.closest('#itr_wand_settings') : null;
    if (!target) return;

    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();
    syncMobileViewport();
    setTimeout(syncMobileViewport, 60);
    setTimeout(syncMobileViewport, 180);
}

document.addEventListener('pointerdown', prepareSettingsOpen, true);
window.visualViewport?.addEventListener('resize', syncMobileViewport);
window.visualViewport?.addEventListener('scroll', syncMobileViewport);
window.addEventListener('orientationchange', () => {
    setTimeout(syncMobileViewport, 80);
    setTimeout(syncMobileViewport, 220);
});
window.addEventListener('resize', syncMobileViewport);

if (!ConnectionManagerRequestService.__inputTranslatorNuancePatch) {
    ConnectionManagerRequestService.sendRequest = async function(profileId, prompt, maxTokens, custom, overridePayload) {
        let patchedPrompt = prompt;
        const isTranslation = typeof patchedPrompt === 'string' && patchedPrompt.includes(translationMarker);
        const isCompile = typeof patchedPrompt === 'string' && patchedPrompt.includes(compileMarker);
        const isTranslatorRequest = isTranslation || isCompile;

        if (isCompile) {
            const compileInput = getCompileInput(patchedPrompt);
            if (compileInput && !KOREAN_RE.test(compileInput)) {
                setTimeout(saveCompactedSettings, 0);
                return { content: compileInput };
            }
        }

        if (isTranslation) {
            if (!patchedPrompt.includes(alreadyEnhanced)) {
                patchedPrompt = patchedPrompt.includes(oldCapsRule)
                    ? patchedPrompt.replace(oldCapsRule, enhancedBlock)
                    : patchedPrompt.replace(
                        '- Match the source\'s register and character voice naturally. Avoid stiff literal translation, Korean calques, awkward machine-like English, purple prose, excessive slang, and unnecessarily literary wording.',
                        match => `${match}\n${enhancedBlock}`,
                    );
            }

            // Replace only built-in rule lines, never matching text in user data.
            const expressionRules = SillyTavern.getContext().extensionSettings?.inputTranslator?.expressionRules;
            const ruleKeys = new Map([
                ['- Put spoken dialogue in double quotation marks.', 'dialogue'],
                ['- Put direct internal thoughts in single quotation marks. Keep indirect thoughts, perceptions, and narration as ordinary prose.', 'thought'],
                [enhancedBlock.split('\n').at(-1), 'emphasis'],
            ]);
            const settingsStart = patchedPrompt.indexOf('\n<SETTINGS>');
            if (settingsStart >= 0 && expressionRules) {
                patchedPrompt = patchedPrompt.slice(0, settingsStart).split('\n').map(line => {
                    if (!ruleKeys.has(line)) return line;
                    const entry = expressionRules[ruleKeys.get(line)];
                    return entry?.mode === 'custom' && typeof entry.rule === 'string' && entry.rule.trim()
                        ? entry.rule.trim() : line;
                }).join('\n') + patchedPrompt.slice(settingsStart);
            }

            patchedPrompt = patchedPrompt
                .replace(/\n*<SETTINGS>\s*<\/SETTINGS>\n*/g, '\n')
                .replace(/\n*<PREVIOUS_OUTPUT>\s*<\/PREVIOUS_OUTPUT>\n*/g, '\n')
                .replace(/\n{3,}/g, '\n\n');

            // One translation = one provider request. The old >2200-character
            // chunking path duplicated the full translation prompt, settings,
            // and chat context for every chunk and increased both latency and
            // input-token cost. Typical composer input does not need it.
            const result = await originalSendRequest(
                profileId,
                patchedPrompt,
                maxTokens,
                custom,
                getCompatibleOverride(overridePayload),
            );
            setTimeout(saveCompactedSettings, 0);
            return result;
        }

        const result = await originalSendRequest(
            profileId,
            patchedPrompt,
            maxTokens,
            custom,
            getCompatibleOverride(overridePayload),
        );
        if (isTranslatorRequest) setTimeout(saveCompactedSettings, 0);
        return result;
    };
    ConnectionManagerRequestService.__inputTranslatorNuancePatch = true;
}

injectMobileUiFix();
syncMobileViewport();
saveCompactedSettings();
await import('./index.js');
