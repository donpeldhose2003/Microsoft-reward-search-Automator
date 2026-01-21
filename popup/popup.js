document.addEventListener('DOMContentLoaded', () => {
    // Elements
    const startBtn = document.getElementById('startBtn');
    const stopBtn = document.getElementById('stopBtn');
    const logsDiv = document.getElementById('logs');
    const statusIndicator = document.getElementById('statusIndicator');
    const progressText = document.getElementById('progressText');
    const currentMode = document.getElementById('currentMode');
    const progressFill = document.getElementById('progressFill');

    // Input Elements
    const desktopCountInput = document.getElementById('desktopCount');
    const mobileCountInput = document.getElementById('mobileCount');
    const minDelayInput = document.getElementById('minDelay');
    const maxDelayInput = document.getElementById('maxDelay');

    // Load saved settings
    chrome.storage.local.get(['desktopCount', 'mobileCount', 'minDelay', 'maxDelay'], (result) => {
        if (result.desktopCount !== undefined) desktopCountInput.value = result.desktopCount;
        if (result.mobileCount !== undefined) mobileCountInput.value = result.mobileCount;
        if (result.minDelay !== undefined) minDelayInput.value = result.minDelay;
        if (result.maxDelay !== undefined) maxDelayInput.value = result.maxDelay;
    });

    // Save settings on change
    const saveSettings = () => {
        chrome.storage.local.set({
            desktopCount: parseInt(desktopCountInput.value),
            mobileCount: parseInt(mobileCountInput.value),
            minDelay: parseInt(minDelayInput.value),
            maxDelay: parseInt(maxDelayInput.value)
        });
    };

    [desktopCountInput, mobileCountInput, minDelayInput, maxDelayInput].forEach(el => {
        el.addEventListener('change', saveSettings);
    });

    // Message Listener
    chrome.runtime.onMessage.addListener((message) => {
        if (message.type === 'STATUS_UPDATE') {
            updateUI(message.data);
        } else if (message.type === 'LOG') {
            addLog(message.message);
        } else if (message.type === 'FINISHED') {
            resetUI();
            addLog('Automation complete!');
        }
    });

    // Check initial status
    chrome.runtime.sendMessage({ type: 'GET_STATUS' }, (response) => {
        if (response && response.isRunning) {
            setRunningState();
            updateUI(response);
        }
    });

    // Buttons
    startBtn.addEventListener('click', () => {
        const config = {
            desktopCount: parseInt(desktopCountInput.value),
            mobileCount: parseInt(mobileCountInput.value),
            minDelay: parseInt(minDelayInput.value),
            maxDelay: parseInt(maxDelayInput.value)
        };

        // Auto-save before starting
        saveSettings();

        chrome.runtime.sendMessage({ type: 'START_AUTOMATION', config });
        setRunningState();
        addLog('Starting automation...');
    });

    stopBtn.addEventListener('click', () => {
        chrome.runtime.sendMessage({ type: 'STOP_AUTOMATION' });
        resetUI();
        addLog('Automation stopped by user.');
    });

    function setRunningState() {
        startBtn.disabled = true;
        stopBtn.disabled = false;
        statusIndicator.className = 'status-indicator running';
        statusIndicator.textContent = 'Running...';
    }

    function resetUI() {
        startBtn.disabled = false;
        stopBtn.disabled = true;
        statusIndicator.className = 'status-indicator ready';
        statusIndicator.textContent = 'Ready';
        currentMode.textContent = 'Idle';
        progressFill.style.width = '0%';
        progressText.textContent = '0 / 0';
    }

    function updateUI(data) {
        if (!data) return;

        const { currentCount, totalTarget, mode, progress } = data;

        // Update progress bar
        if (totalTarget > 0) {
            const percentage = Math.round((currentCount / totalTarget) * 100);
            progressFill.style.width = `${percentage}%`;
        }

        progressText.textContent = `${currentCount} / ${totalTarget}`;
        currentMode.textContent = mode === 'desktop' ? 'Desktop Mode' : (mode === 'mobile' ? 'Mobile Mode' : 'Idle');
    }

    function addLog(msg) {
        const div = document.createElement('div');
        div.className = 'log-entry';
        div.textContent = `[${new Date().toLocaleTimeString()}] ${msg}`;
        logsDiv.prepend(div);
    }
});
