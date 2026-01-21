// Import words array
importScripts('../utils/words.js');

// State
let isRunning = false;
let config = {};
let currentTask = null; // { type: 'desktop' | 'mobile', count: 0, target: 0 }
let searchTabId = null;
let automationQueue = []; // Array of 'desktop' or 'mobile' strings
let completedCounts = { desktop: 0, mobile: 0 };
let totalTargets = { desktop: 0, mobile: 0 };

// Listen for messages
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === 'START_AUTOMATION') {
        startAutomation(message.config);
    } else if (message.type === 'STOP_AUTOMATION') {
        stopAutomation();
    } else if (message.type === 'GET_STATUS') {
        sendResponse(getStatus());
    }
    return true; // Keep channel open for async response
});

// Watch for tab removal to avoid errors if user closes the search tab manually
chrome.tabs.onRemoved.addListener((tabId) => {
    if (tabId === searchTabId) {
        searchTabId = null;
    }
});

function getStatus() {
    const mode = currentTask ? currentTask.type : 'idle';
    const currentCount = currentTask ? currentTask.count : 0;
    const totalTarget = currentTask ? currentTask.target : 0;

    return {
        isRunning,
        mode,
        currentCount,
        totalTarget,
        progress: totalTarget > 0 ? (currentCount / totalTarget) : 0
    };
}

function broadcastStatus() {
    chrome.runtime.sendMessage({
        type: 'STATUS_UPDATE',
        data: getStatus()
    }).catch(() => { }); // Ignore errors if popup is closed
}

function stopAutomation() {
    isRunning = false;
    currentTask = null;
    automationQueue = [];
    broadcastStatus();

    // Clean up tab
    if (searchTabId) {
        chrome.tabs.remove(searchTabId).catch(() => { });
        searchTabId = null;
    }

    // Reset mobile UA just in case
    toggleMobileUA(false);
}

async function startAutomation(userConfig) {
    if (isRunning) return;

    isRunning = true;
    config = userConfig;

    completedCounts = { desktop: 0, mobile: 0 };
    totalTargets = { desktop: config.desktopCount, mobile: config.mobileCount };

    // Build queue: Desktop first, then Mobile
    automationQueue = [];
    if (config.desktopCount > 0) automationQueue.push('desktop');
    if (config.mobileCount > 0) automationQueue.push('mobile');

    processQueue();
}

async function processQueue() {
    if (!isRunning) return;

    if (automationQueue.length === 0) {
        stopAutomation();
        chrome.runtime.sendMessage({ type: 'FINISHED' }).catch(() => { });
        return;
    }

    const mode = automationQueue[0];
    const target = totalTargets[mode];

    currentTask = { type: mode, count: completedCounts[mode], target: target };
    broadcastStatus();

    // Identify if we finished this mode
    if (completedCounts[mode] >= target) {
        automationQueue.shift(); // Remove this mode
        processQueue(); // Next mode
        return;
    }

    // Set UA
    if (mode === 'mobile') {
        await toggleMobileUA(true);
    } else {
        await toggleMobileUA(false);
    }

    // Perform Search
    await performSearch();

    // Increment and loop
    completedCounts[mode]++;

    // Update status immediately after increment
    currentTask.count = completedCounts[mode];
    broadcastStatus();

    // Random Delay before next search
    const delay = getRandomDelay(config.minDelay, config.maxDelay);
    chrome.runtime.sendMessage({ type: 'LOG', message: `Waiting ${delay / 1000}s...` }).catch(() => { });

    setTimeout(() => {
        processQueue();
    }, delay);
}

async function performSearch() {
    if (!isRunning) return;

    const query = generateQuery();
    const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}`;

    if (searchTabId) {
        // Update existing tab
        try {
            await chrome.tabs.update(searchTabId, { url: url, active: false }); // active: false to keep in background if possible
        } catch (e) {
            searchTabId = null; // Tab dead
        }
    }

    if (!searchTabId) {
        // Create new tab
        const tab = await chrome.tabs.create({ url: url, active: false });
        searchTabId = tab.id;
    }

    // Wait a bit for the page to "load" and register (simulated browsing time)
    // We can't easily detect if the points actually registered without content scripts, 
    // but just loading the URL usually counts.
    await new Promise(r => setTimeout(r, 2000));
}

function generateQuery() {
    // Combine 1-3 random words
    const count = Math.floor(Math.random() * 3) + 1;
    const words = [];
    for (let i = 0; i < count; i++) {
        words.push(self.SEARCH_WORDS[Math.floor(Math.random() * self.SEARCH_WORDS.length)]);
    }
    return words.join(' ');
}

function getRandomDelay(min, max) {
    return (Math.floor(Math.random() * (max - min + 1)) + min) * 1000;
}

async function toggleMobileUA(enable) {
    // Logic to enable/disable the declarative net request rule
    const ruleId = 1; // ID from mobile_ua_rules.json

    const currentRules = await chrome.declarativeNetRequest.getEnabledRulesInRuleset('mobile_ua');
    // Usually rules in 'rule_resources' are static, but we can enable/disable rule sets or dynamic rules.
    // Actually, for static rules defined in manifest under `rule_resources`, they are enabled if `enabled: true` in manifest.
    // Our manifest has `enabled: false`. So we turn it on/off.

    await chrome.declarativeNetRequest.updateEnabledRulesets({
        enableRulesetIds: enable ? ['mobile_ua'] : [],
        disableRulesetIds: enable ? [] : ['mobile_ua']
    });
}
