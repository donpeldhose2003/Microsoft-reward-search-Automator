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



// Wrapper for processQueue to catch errors
function processQueue() {
    processQueueAsync().catch(err => {
        console.error(err);
        chrome.runtime.sendMessage({ type: 'LOG', message: `Error: ${err.message}` }).catch(() => { });
        isRunning = false;
        broadcastStatus();
    });
}

async function processQueueAsync() {
    if (!isRunning) return;

    // Check if SEARCH_WORDS loaded
    if (!self.SEARCH_WORDS || self.SEARCH_WORDS.length === 0) {
        throw new Error("Word list not loaded. Check utils/words.js");
    }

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
    try {
        if (mode === 'mobile') {
            await toggleMobileUA(true);
        } else {
            await toggleMobileUA(false);
        }
    } catch (e) {
        chrome.runtime.sendMessage({ type: 'LOG', message: `UA Error: ${e.message}` }).catch(() => { });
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

    try {
        const query = generateQuery();
        // Add parameters to look like a real search
        // form=QBRE (Query Builder / Search Bar)
        // qs=n (No query suggestions used)
        // pq={query} (Partial query - usually matches q)
        // sc=8-8 (Source code - randomish)
        const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&form=QBRE&qs=n&pq=${encodeURIComponent(query)}&sc=8-8&sp=-1&lq=0`;

        chrome.runtime.sendMessage({ type: 'LOG', message: `Searching for: "${query}"` }).catch(() => { });

        if (searchTabId) {
            // Update existing tab
            try {
                const tab = await chrome.tabs.get(searchTabId);
                if (tab) {
                    await chrome.tabs.update(searchTabId, { url: url, active: true });
                } else {
                    searchTabId = null;
                }
            } catch (e) {
                // Tab might not exist
                searchTabId = null;
            }
        }

        if (!searchTabId) {
            // Create new tab
            const tab = await chrome.tabs.create({ url: url, active: true });
            searchTabId = tab.id;
        }

        // Wait for page to load and register points
        await new Promise(r => setTimeout(r, 4000));

    } catch (e) {
        throw new Error(`Search failed: ${e.message}`);
    }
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
